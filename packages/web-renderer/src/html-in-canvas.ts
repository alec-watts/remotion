import {prepareFittedCanvases} from './drawing/prepare-fitted-canvases';
type Canvas2DWithDrawElement = CanvasRenderingContext2D & {
	drawElementImage: (
		element: Element,
		dx: number,
		dy: number,
		dwidth: number,
		dheight: number,
	) => void;
};

type HTMLCanvasWithLayoutSubtree = HTMLCanvasElement & {
	layoutSubtree?: boolean;
	requestPaint?: () => void;
};

export const supportsNativeHtmlInCanvas = (): boolean => {
	if (typeof document === 'undefined') {
		return false;
	}

	const ctx = document
		.createElement('canvas')
		.getContext('2d') as Canvas2DWithDrawElement | null;
	return typeof ctx?.drawElementImage === 'function';
};

export const containsLayoutSubtreeCanvas = (element: HTMLElement): boolean => {
	return Array.from(element.querySelectorAll('canvas')).some(
		(canvas) =>
			(canvas as HTMLCanvasWithLayoutSubtree).layoutSubtree === true ||
			canvas.getAttribute('content') === 'drawable',
	);
};

const NATIVE_PAINT_TIMEOUT_MS = 5_000;

export type HtmlInCanvasContext = {
	layoutCanvas: HTMLCanvasWithLayoutSubtree;
	ctx: Canvas2DWithDrawElement;
	wasDrawable: boolean;
	paintTimedOut: boolean;
};

/**
 * Sets up a persistent drawable canvas that wraps the scaffold div.
 * Must be called once before rendering begins; the canvas stays in the DOM for the
 * lifetime of the render.
 */
export const setupHtmlInCanvas = ({
	wrapper,
	div,
	width,
	height,
	pixelDensity,
}: {
	wrapper: HTMLDivElement;
	div: HTMLDivElement;
	width: number;
	height: number;
	pixelDensity: number;
}): HtmlInCanvasContext | null => {
	if (!supportsNativeHtmlInCanvas()) {
		return null;
	}

	const layoutCanvas = document.createElement(
		'canvas',
	) as HTMLCanvasWithLayoutSubtree;
	layoutCanvas.setAttribute('content', 'drawable');
	layoutCanvas.layoutSubtree = true;

	layoutCanvas.width = Math.ceil(width * pixelDensity);
	layoutCanvas.height = Math.ceil(height * pixelDensity);
	layoutCanvas.style.position = 'absolute';
	layoutCanvas.style.top = '0';
	layoutCanvas.style.left = '0';
	layoutCanvas.style.width = `${width}px`;
	layoutCanvas.style.height = `${height}px`;
	// The wrapper has visibility:hidden which is inherited. Override it so
	// Chromium's paint pipeline creates a paint record for the layoutsubtree
	// children. The spec says children "behave as if visible" but in practice
	// inherited visibility:hidden can suppress the internal snapshot.
	layoutCanvas.style.visibility = 'visible';

	const maybeCtx = layoutCanvas.getContext(
		'2d',
	) as Canvas2DWithDrawElement | null;
	if (
		!maybeCtx ||
		typeof maybeCtx.drawElementImage !== 'function' ||
		typeof layoutCanvas.requestPaint !== 'function'
	) {
		layoutCanvas.width = 0;
		layoutCanvas.height = 0;
		return null;
	}

	const wasDrawable = div.hasAttribute('drawable');
	div.setAttribute('drawable', '');
	wrapper.removeChild(div);
	layoutCanvas.appendChild(div);
	wrapper.appendChild(layoutCanvas);

	return {layoutCanvas, ctx: maybeCtx, wasDrawable, paintTimedOut: false};
};

const waitForPaint = (
	htmlInCanvasContext: HtmlInCanvasContext,
	signal: AbortSignal | null,
	timeoutInMilliseconds: number,
): Promise<void> => {
	const {layoutCanvas} = htmlInCanvasContext;
	return new Promise((resolve, reject) => {
		let paintTimer: ReturnType<typeof setTimeout> | null = null;
		let onPaint: () => void = () => undefined;
		let onAbort: () => void = () => undefined;

		const cleanup = () => {
			layoutCanvas.removeEventListener('paint', onPaint);
			signal?.removeEventListener('abort', onAbort);
			if (paintTimer !== null) {
				clearTimeout(paintTimer);
			}
		};

		onAbort = () => {
			cleanup();
			reject(signal!.reason);
		};

		onPaint = () => {
			// Chromium dispatches paint during compositor commit. Resume in a new task
			// so WebGL context eviction cannot destroy a texture layer during commit.
			// Remove this workaround once the Chromium fix ships in supported Chrome versions.
			// https://github.com/remotion-dev/remotion/issues/12293
			if (paintTimer !== null) {
				clearTimeout(paintTimer);
			}

			paintTimer = setTimeout(() => {
				cleanup();
				resolve();
			}, 0);
		};

		if (signal?.aborted) {
			onAbort();
			return;
		}

		layoutCanvas.addEventListener('paint', onPaint, {once: true});
		signal?.addEventListener('abort', onAbort, {once: true});
		paintTimer = setTimeout(() => {
			cleanup();
			htmlInCanvasContext.paintTimedOut = true;
			reject(
				new Error(
					`Native canvas paint timed out after ${timeoutInMilliseconds}ms`,
				),
			);
		}, timeoutInMilliseconds);
		try {
			layoutCanvas.requestPaint!();
		} catch (error) {
			cleanup();
			reject(error);
		}
	});
};

// A decoded, explicitly sized image can use the same layout zoom as
// surrounding text. Responsive sources can change during layout.
const canScaleImage = (image: HTMLImageElement, root: HTMLElement) => {
	if (
		!image.complete ||
		!image.naturalWidth ||
		image.srcset ||
		image.currentCSSZoom !== 1
	)
		return false;
	const rect = image.getBoundingClientRect();
	return (
		rect.left === 0 &&
		rect.top === 0 &&
		rect.width === root.offsetWidth &&
		rect.height === root.offsetHeight &&
		getComputedStyle(image).transform === 'none'
	);
};

// Snap box edges during layout, as Chrome does when launched with a
// device scale. Scaling the recorded paint alone blends partial pixels.
const prepareScaledLayout = (
	canvas: HTMLCanvasElement,
	root: HTMLElement,
	scale: number | null,
) => {
	if (
		!scale ||
		scale === 1 ||
		root.querySelector(
			':not(img, div, span, p, b, strong, i, em, u, s, br, h1, h2, h3, h4, h5, h6)',
		) ||
		Array.from(root.querySelectorAll('img')).some(
			(image) => scale < 0.5 || !canScaleImage(image, root),
		)
	)
		return null;
	const {style} = canvas;
	const previous = style.getPropertyValue('zoom');
	const priority = style.getPropertyPriority('zoom');
	// Below 50%, Chrome lays out at half size and scales the result.
	const zoom = Math.max(0.5, scale);
	style.setProperty('zoom', String(zoom), 'important');
	return {
		ratio: scale / zoom,
		[Symbol.dispose]: () => style.setProperty('zoom', previous, priority),
	};
};

/**
 * Triggers a fresh paint record via requestPaint(), waits for the paint event,
 * then captures the element into an OffscreenCanvas using drawElementImage.
 *
 * The caller is responsible for ensuring the frame content is ready (via
 * waitForReady) before calling this function.
 */
export const drawWithHtmlInCanvas = async ({
	outputSize,
	scale,
	htmlInCanvasContext,
	element,
	scaledWidth,
	scaledHeight,
	signal,
	transparent,
	timeoutInMilliseconds,
}: {
	outputSize: {width: number; height: number} | null;
	htmlInCanvasContext: HtmlInCanvasContext;
	element: HTMLElement;
	scale: number | null;
	scaledWidth: number;
	scaledHeight: number;
	signal: AbortSignal | null;
	transparent: boolean;
	timeoutInMilliseconds: number | null;
}): Promise<OffscreenCanvasRenderingContext2D> => {
	const {ctx, layoutCanvas} = htmlInCanvasContext;

	// Round the backing store only. Stretching the paint record to the
	// next whole pixel shifts edges throughout an odd-sized composition.
	const width = Math.ceil(scaledWidth);
	const height = Math.ceil(scaledHeight);
	if (layoutCanvas.width !== width || layoutCanvas.height !== height) {
		layoutCanvas.width = width;
		layoutCanvas.height = height;
	}

	using layout = signal?.aborted
		? null
		: prepareScaledLayout(layoutCanvas, element, scale);
	using _canvases =
		!signal?.aborted &&
		/Chrom(?:e|ium)\/15[89]\./.test(
			element.ownerDocument.defaultView?.navigator.userAgent ?? '',
		)
			? prepareFittedCanvases(element, scale ?? 1)
			: null;
	await waitForPaint(
		htmlInCanvasContext,
		signal,
		timeoutInMilliseconds ?? NATIVE_PAINT_TIMEOUT_MS,
	);

	ctx.reset();
	if (layout) {
		// Layout is quantized to CSS subpixels. Use the recorded extent to
		// avoid stretching the interior by the final fraction of a pixel.
		const rect = element.getBoundingClientRect();
		ctx.drawElementImage(
			element,
			0,
			0,
			rect.width * layout.ratio,
			rect.height * layout.ratio,
		);
	} else {
		ctx.drawElementImage(element, 0, 0, scaledWidth, scaledHeight);
	}

	const offscreen = new OffscreenCanvas(
		outputSize?.width ?? width,
		outputSize?.height ?? height,
	);
	const offCtx = offscreen.getContext('2d', {alpha: transparent});
	if (!offCtx) {
		throw new Error('Could not get offscreen context');
	}

	if (!transparent) {
		offCtx.fillRect(0, 0, width, height);
	}

	offCtx.drawImage(layoutCanvas, 0, 0);
	return offCtx;
};

export const teardownHtmlInCanvas = ({
	htmlInCanvasContext,
	wrapper,
	div,
}: {
	htmlInCanvasContext: HtmlInCanvasContext;
	wrapper: HTMLDivElement;
	div: HTMLDivElement;
}) => {
	const {layoutCanvas, wasDrawable} = htmlInCanvasContext;
	layoutCanvas.removeChild(div);
	layoutCanvas.width = 0;
	layoutCanvas.height = 0;
	wrapper.removeChild(layoutCanvas);
	wrapper.appendChild(div);
	if (!wasDrawable) {
		div.removeAttribute('drawable');
	}
};
