import {splitAtTopLevel} from './background-image-rect';
import {
	gradientOrigins,
	drawImageThroughReadbackCanvas,
} from './draw-dom-element';
import {fitsGradientSurface} from './gradient-surface';
import {hasLocalLayers} from './inset-paint';
import {isWebKit} from './opacity';
import {svgStylesBeforeFilter} from './preserve-svg-style-selectors';
import {
	needsInlineBackground,
	turnSvgIntoDrawable,
} from './turn-svg-into-drawable';

// A comma inside a color function or between stops is not a layer boundary.
export const needsGradientImage = (image: string) =>
	image.includes('repeating-') ||
	image.includes('conic-gradient(') ||
	(image.includes('radial-gradient(') &&
		splitAtTopLevel(image, ',').length > 1);

// Keep the mounted filter intact during capture. Writing an identity
// filter into the style attribute can activate layout selectors.
export const paintingGradientGroup = new WeakSet<Element>();

export const needsGradientGroup = (element: Node, style: CSSStyleDeclaration) =>
	(element instanceof SVGSVGElement ||
		(element instanceof HTMLElement &&
			(element instanceof HTMLImageElement ||
				element instanceof HTMLCanvasElement ||
				element.hasChildNodes() ||
				style.borderWidth !== '0px' ||
				style.boxShadow !== 'none' ||
				style.outlineStyle !== 'none'))) &&
	(needsGradientImage(style.backgroundImage) ||
		style.backgroundImage.startsWith('radial-gradient('));

const probed = new WeakSet<HTMLImageElement>();
const underlays = new WeakMap<HTMLImageElement, HTMLImageElement>();
const images = new WeakMap<Element, {key: string; image: HTMLImageElement}>();

// Delegate tile painting to CSS, including negative stops, transparent
// periods and layered tiles. Only paint the background, never the subtree.
export const getGradientImage = async ({
	context,
	textMask,
	layout,
	element,
	style,
	rect,
	backgroundColor,
	scale,
}: {
	context: OffscreenCanvasRenderingContext2D | null;
	layout: DOMRect | null;
	textMask: boolean;
	element: Element;
	style: CSSStyleDeclaration;
	rect: DOMRect;
	backgroundColor: string;
	scale: number;
}) => {
	const {width, height} = rect;
	const original =
		element instanceof SVGSVGElement
			? svgStylesBeforeFilter.get(element)
			: undefined;
	const geometry = original ?? style;
	const {color, backgroundImage} = geometry;
	if (
		!hasLocalLayers(backgroundImage) ||
		(!textMask && geometry.backgroundClip.includes('text')) ||
		geometry.backgroundAttachment
			.split(',')
			.some((value) => value.trim() !== 'scroll')
	)
		return null;
	// A separately painted background is invisible to blend operations
	// inside the serialized SVG. Keep the two in the same image.
	if (element instanceof SVGSVGElement && needsInlineBackground(element))
		return null;
	const w = Math.ceil(width * scale);
	const h = Math.ceil(height * scale);
	if (!fitsGradientSurface(w, h)) return null;
	// WebKit clips offset content to the foreignObject bounds even with
	// visible overflow. Use its local origin there. Other engines need the
	// original CSS paint origin for rounding at sharp stops and tile edges.
	const webkit = isWebKit(navigator.userAgent);
	const left = webkit ? 0 : rect.left;
	const top = webkit ? 0 : rect.top;
	// Measured bounds include inherited zoom. Replay CSS lengths in the
	// original coordinate space so stops, tile sizes and insets scale together.
	const zoom = element.currentCSSZoom ?? 1;
	const paint = {
		zoom,
		position: 'absolute',
		left:
			(layout ? layout.left - (webkit ? rect.left : 0) : left) / zoom + 'px',
		top: (layout ? layout.top - (webkit ? rect.top : 0) : top) / zoom + 'px',
		// Adjacent tiles need hard seams. Spaced tiles have real gaps, so
		// preserve the author's sampling of fractional tile sizes.
		imageRendering: geometry.backgroundRepeat.includes('space')
			? style.imageRendering
			: 'pixelated',
		width: (layout?.width ?? width) / zoom + 'px',
		height: (layout?.height ?? height) / zoom + 'px',
		boxSizing: 'border-box',
		borderStyle: 'solid',
		borderColor: 'transparent',
		borderWidth: geometry.borderWidth,
		// A single radial gradient is still clipped by the caller.
		borderRadius: needsGradientImage(backgroundImage)
			? geometry.borderRadius
			: '0px',
		padding: geometry.padding,
		color,
		backgroundImage,
		backgroundColor: original?.backgroundColor ?? backgroundColor,
		// The caller clips this image to the actual glyph mask.
		backgroundClip: textMask ? 'border-box' : geometry.backgroundClip,
		backgroundOrigin: geometry.backgroundOrigin,
		backgroundPosition: geometry.backgroundPosition,
		backgroundSize: geometry.backgroundSize,
		backgroundRepeat: geometry.backgroundRepeat,
		backgroundBlendMode: geometry.backgroundBlendMode,
	};
	// Firefox fits the SVG to the transformed destination. Stretch only
	// for unequal scales, since changing the aspect mode also affects
	// intrinsic image dimensions and offset tile rounding in Firefox.
	const matrix =
		context && /Firefox\//.test(navigator.userAgent)
			? context.getTransform()
			: null;
	const stretch =
		w * height !== h * width ||
		(matrix !== null &&
			Math.hypot(matrix.a, matrix.b) !== Math.hypot(matrix.c, matrix.d));
	const key = JSON.stringify([w, h, left, top, width, height, stretch, paint]);
	const cached = images.get(element);
	if (cached?.key === key) return cached.image;
	const ns = 'http://www.w3.org/2000/svg';
	const svg = document.createElementNS(ns, 'svg');
	svg.setAttribute('width', String(w));
	svg.setAttribute('height', String(h));
	svg.setAttribute('viewBox', `${left} ${top} ${width} ${height}`);
	if (stretch) svg.setAttribute('preserveAspectRatio', 'none');

	const foreign = document.createElementNS(ns, 'foreignObject');
	foreign.setAttribute('overflow', 'visible');
	foreign.setAttribute('width', String(width));
	foreign.setAttribute('height', String(height));
	const box = document.createElement('div');
	Object.assign(box.style, paint);
	foreign.appendChild(box);
	svg.appendChild(foreign);
	const probe = (window as any).layerProbe;
	const layers = splitAtTopLevel(backgroundImage, ',');
	let under: HTMLImageElement | null = null;
	if (
		probe &&
		!probe.startsWith('single') &&
		layers.length === 2 &&
		geometry.backgroundRepeat.includes('space')
	) {
		console.log('CHECK layers', probe, JSON.stringify(paint), rect.x, rect.y);
		const lower = box.cloneNode(false) as HTMLDivElement;
		lower.style.backgroundImage = layers[1];
		box.style.backgroundImage = layers[0];
		box.style.backgroundColor = 'transparent';
		if (
			probe.startsWith('ctx') ||
			probe === 'planes' ||
			probe === 'color' ||
			probe === 'flat' ||
			probe === 'overlay' ||
			probe === 'readback'
		) {
			lower.style.backgroundColor = 'transparent';
			box.replaceWith(lower);
			under = await turnSvgIntoDrawable(svg, new Set(), null);
			lower.replaceWith(box);
		} else if (
			probe === 'stack' ||
			probe === 'isolated' ||
			probe === 'separate'
		) {
			if (probe === 'isolated') box.style.isolation = 'isolate';
			if (probe === 'separate') {
				const other = foreign.cloneNode(false);
				other.appendChild(lower);
				svg.prepend(other);
			} else foreign.prepend(lower);
		} else {
			box.replaceWith(lower);
			under = await turnSvgIntoDrawable(svg, new Set(), null);
			lower.replaceWith(box);
		}
	}
	// A page may block data images. Leave the canvas fallback available
	// and do not cache a failed load.
	const image = await turnSvgIntoDrawable(svg, new Set(), null).catch(
		() => null,
	);
	if (!image) return null;
	if (
		probe?.startsWith('single') &&
		layers.length === 2 &&
		geometry.backgroundRepeat.includes('space')
	) {
		probed.add(image);
		const make = async (n: number) => {
			if (probe.includes('group')) {
				const group = document.createElementNS(ns, 'g');
				group.appendChild(foreign);
				svg.appendChild(group);
			} else if (probe.includes('lower')) {
				box.style.backgroundImage = layers[1];
			} else if (probe.includes('blank')) {
				box.style.backgroundImage = 'none';
			} else if (!probe.includes('same'))
				box.setAttribute('data-pass', String(n));
			return turnSvgIntoDrawable(svg, new Set(), null);
		};
		const draw = (layer: HTMLImageElement, read: boolean) => {
			const c = new OffscreenCanvas(w, h).getContext('2d', {
				willReadFrequently: read,
			})!;
			c.drawImage(layer, 0, 0);
			if (probe.includes('flush')) c.getImageData(0, 0, 1, 1);
			return c.canvas;
		};
		if (probe.includes('self')) draw(image, false);
		if (probe.includes('layer')) {
			for (const [i, layer] of layers.entries()) {
				box.style.backgroundImage = layer;
				box.style.backgroundColor = 'transparent';
				draw(await make(i), false);
			}
			Object.assign(box.style, paint);
		} else if (probe.includes('clone')) {
			const painted = draw(await make(1), false);
			if (probe.includes('sync'))
				painted.getContext('2d')!.getImageData(0, 0, 1, 1);
			if (probe.includes('copy')) (await createImageBitmap(painted)).close();
			if (probe.includes('encode')) await painted.convertToBlob();
			if (probe.includes('decode')) await image.decode();
		} else if (probe.includes('bitmap'))
			(await createImageBitmap(image)).close();
		else if (probe.includes('repeat')) {
			draw(image, false);
			draw(image, false);
		}
		if (probe.includes('raf'))
			await new Promise((r) => requestAnimationFrame(r));
	}
	if (under) underlays.set(image, under);
	images.set(element, {key, image});
	return image;
};

// A repeated tile can use accelerated sampling even when its destination
// uses readback for the mask or filter. Rasterize the SVG at the transformed
// density so a magnified hard stop stays sharp along each axis.
export const paintGradientTile = (
	context: OffscreenCanvasRenderingContext2D,
	image: HTMLImageElement,
	rect: DOMRect,
) => {
	const {a, b, c, d} = context.getTransform();
	const width = Math.max(
		image.naturalWidth,
		Math.ceil(rect.width * Math.hypot(a, b)),
	);
	const height = Math.max(
		image.naturalHeight,
		Math.ceil(rect.height * Math.hypot(c, d)),
	);
	if (!fitsGradientSurface(width, height)) return false;
	const mode = import.meta.env.VITE_SAMPLE_MODE ?? '';
	const size = mode.includes('big') ? 512 : 0;
	const tile = mode.includes('html')
		? document.createElement('canvas')
		: new OffscreenCanvas(1, 1);
	tile.width = Math.max(size, width);
	tile.height = Math.max(size, height);
	try {
		const source = tile.getContext('2d', {
			willReadFrequently:
				(window as any).layerProbe === 'singleCold' &&
				width === 162 &&
				height === 102,
		}) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
		if (!source) return false;
		const lower = underlays.get(image);
		const probe = (window as any).layerProbe;
		if (lower && probe === 'planes') {
			for (const [name, layer] of [
				['bottom', lower],
				['top', image],
			] as const) {
				const ctx = new OffscreenCanvas(width, height).getContext('2d')!;
				ctx.drawImage(layer, 0, 0, width, height);
				console.log(
					'CHECK layer',
					name,
					[0, 1, 2, 3, 12, 14, 24, 26, 36, 38, 48, 50]
						.map((x) =>
							[6, 7, 8, 9, 17, 18, 19]
								.map((y) => ctx.getImageData(x, y, 1, 1).data.join(','))
								.join('/'),
						)
						.join('|'),
				);
			}
		}
		if (lower && probe === 'composite')
			source.drawImage(lower, 0, 0, width, height);
		if (lower && probe === 'opaque') {
			const ctx = new OffscreenCanvas(width, height).getContext('2d', {
				alpha: false,
			})!;
			ctx.drawImage(lower, 0, 0, width, height);
			ctx.drawImage(image, 0, 0, width, height);
			source.drawImage(ctx.canvas, 0, 0);
		} else if (!probe?.includes('skip') || !probed.has(image))
			source.drawImage(image, 0, 0, width, height);
		if (
			lower &&
			(probe === 'split' || probe === 'direct' || probe === 'readback')
		) {
			if (probe === 'direct')
				context.drawImage(lower, rect.left, rect.top, rect.width, rect.height);
			else {
				const ctx = new OffscreenCanvas(width, height).getContext('2d', {
					willReadFrequently: probe === 'readback',
				})!;
				ctx.drawImage(lower, 0, 0, width, height);
				context.drawImage(
					ctx.canvas,
					rect.left,
					rect.top,
					rect.width,
					rect.height,
				);
			}
		}

		if (lower && ['planes', 'color', 'flat', 'overlay'].includes(probe)) {
			const draw = (img: HTMLImageElement, options: any) => {
				const ctx = new OffscreenCanvas(width, height).getContext(
					'2d',
					options,
				)! as OffscreenCanvasRenderingContext2D;
				ctx.drawImage(img, 0, 0, width, height);
				return ctx.canvas;
			};
			const opts = probe === 'color' ? {colorSpace: 'display-p3'} : {};
			source.clearRect(0, 0, width, height);
			source.fillStyle = '#263c61';
			source.fillRect(0, 0, width, height);
			for (const img of [lower, image]) {
				if (probe === 'overlay') {
					context.drawImage(
						draw(img, opts),
						rect.left,
						rect.top,
						rect.width,
						rect.height,
					);
					continue;
				}
				source.drawImage(
					probe === 'flat' ? img : draw(img, opts),
					0,
					0,
					width,
					height,
				);
			}
			if (probe === 'overlay') return true;
		}
		if (lower && probe.startsWith('ctx')) {
			const make = (read: boolean, alpha: boolean) => {
				const tile = probe.includes('html')
					? document.createElement('canvas')
					: new OffscreenCanvas(width, height);
				tile.width = width;
				tile.height = height;
				return tile.getContext('2d', {
					willReadFrequently: read,
					alpha,
				})! as CanvasRenderingContext2D;
			};
			const dst = make(probe.includes('read'), !probe.includes('opaque'));
			const inputs = [lower, image].map((img) => {
				const c = make(false, true);
				c.drawImage(img, 0, 0);
				if (probe.includes('data'))
					c.putImageData(c.getImageData(0, 0, width, height), 0, 0);
				return c.canvas;
			});
			dst.fillStyle = '#263c61';
			if (probe.includes('reverse')) {
				dst.drawImage(inputs[1], 0, 0);
				dst.globalCompositeOperation = 'destination-over';
				dst.drawImage(inputs[0], 0, 0);
				dst.fillRect(0, 0, width, height);
			} else {
				dst.fillRect(0, 0, width, height);
				dst.drawImage(probe.includes('both') ? lower : inputs[0], 0, 0);
				if (probe.includes('atop'))
					dst.globalCompositeOperation = 'source-atop';
				if (probe.includes('pattern')) {
					dst.fillStyle = dst.createPattern(inputs[1], 'no-repeat')!;
					dst.fillRect(0, 0, width, height);
				} else if (probe.includes('direct')) dst.drawImage(image, 0, 0);
				else dst.drawImage(inputs[1], 0, 0);
			}
			source.drawImage(dst.canvas, 0, 0);
		}
		if (probed.has(image)) {
			const dst = new OffscreenCanvas(width, height).getContext('2d', {
				willReadFrequently: true,
			})!;
			if (probe === 'singleFlush') source.getImageData(0, 0, 1, 1);
			dst.drawImage(image, 0, 0, width, height);
			source.clearRect(0, 0, width, height);
			source.drawImage(dst.canvas, 0, 0);
			if (probe.includes('short')) {
				context.drawImage(
					dst.canvas,
					rect.left,
					rect.top,
					rect.width,
					rect.height,
				);
				return true;
			}
		}
		if (mode.includes('flush')) source.getImageData(0, 0, 1, 1);
		context.drawImage(
			tile,
			0,
			0,
			width,
			height,
			rect.left,
			rect.top,
			rect.width,
			rect.height,
		);
		return true;
	} finally {
		tile.width = 0;
		tile.height = 0;
	}
};

// WebKit's accelerated SVG paint can dither flat colors. Keep accelerated
// sampling for explicitly tiled images and radial layers that repeat
// across a border or padding, where CSS uses the same sampling path.
export const drawGradientImage = (
	context: OffscreenCanvasRenderingContext2D,
	drawable: HTMLImageElement,
	rect: DOMRect,
	style: CSSStyleDeclaration,
) => {
	if (isWebKit(navigator.userAgent)) {
		const insetTile =
			(style.backgroundOrigin !== 'border-box' &&
				style.borderWidth !== '0px') ||
			(style.backgroundOrigin === 'content-box' && style.padding !== '0px');
		if (
			// Rasterize spaced tiles on their own surface so the destination's
			// readback mode does not change WebKit's sampling of hard stops.
			(style.backgroundRepeat.includes('space') ||
				(insetTile &&
					style.backgroundRepeat !== 'no-repeat' &&
					gradientOrigins.has(context.canvas))) &&
			paintGradientTile(context, drawable, rect)
		)
			return;
		const tiled =
			style.backgroundRepeat !== 'no-repeat' &&
			((style.backgroundSize !== 'auto' &&
				style.backgroundSize !== 'auto auto') ||
				style.backgroundPosition !== '0% 0%' ||
				(insetTile && style.backgroundImage.includes('radial-gradient(')));
		if (
			!tiled &&
			drawImageThroughReadbackCanvas({
				context,
				drawable,
				fitted: rect,
				preserveOrigin:
					style.backgroundImage.includes('conic-gradient(') ||
					style.borderRadius !== '0px',
			})
		)
			return;
	}

	context.drawImage(drawable, rect.left, rect.top, rect.width, rect.height);
};
