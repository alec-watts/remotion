import {Internals} from 'remotion';
import {
	calculateObjectFit,
	parseObjectFit,
	type ObjectFitResult,
} from './calculate-object-fit';
import {
	calculateTransforms,
	type TransformStyleCache,
} from './calculate-transforms';
import {drawCanvasAtFractionalEdges} from './draw-fractional-canvas';
import {createsStackingContext} from './isolation';

// Object fitting and pixel snapping happen in layout coordinates. The
// replacement canvas inherits CSS transforms and applies them once at paint.
const getLayoutBox = (source: HTMLCanvasElement, root: HTMLElement) => {
	const transformStyleCache: TransformStyleCache = new WeakMap();
	using measurement = calculateTransforms({
		element: source,
		rootElement: root,
		transformStyleCache,
		isolated: false,
	});
	// calculateTransforms keeps the X/Y translate longhand in the measured
	// rectangle. It affects paint, but must not shift the rounded crop.
	const restore: (() => void)[] = [];
	try {
		for (
			let node: HTMLElement | null = source;
			node;
			node = node.parentElement
		) {
			const translate = transformStyleCache.get(node)?.translate;
			if (translate && translate !== 'none') {
				const {style} = node;
				const value = style.translate;
				const priority = style.getPropertyPriority('translate');
				restore.push(() => style.setProperty('translate', value, priority));
				style.setProperty('translate', '0px', 'important');
			}

			if (node === root) break;
		}

		return {
			box: restore.length
				? source.getBoundingClientRect()
				: measurement.dimensions,
			matrix: measurement.totalMatrix,
		};
	} finally {
		for (const reset of restore) reset();
	}
};

const siblingPaint = (node: Element) => {
	const {display, visibility, opacity, zIndex, position} =
		getComputedStyle(node);
	return [display, visibility, opacity, zIndex, position].join(' ');
};

const getGridTracks = (layout: CSSStyleDeclaration) =>
	layout.gridTemplateColumns + ' / ' + layout.gridTemplateRows;

// Chrome can rasterize an opaque stage and a non-overlapping overlay in
// the same backing layer. That fills the last device pixel of a letterbox,
// whereas drawElementImage antialiases the stage against transparent black.
// Restrict this to a full-stage video with simple positioned overlays.
const getVideoBackground = (
	root: HTMLElement,
	source: HTMLCanvasElement,
	fit: ObjectFitResult,
	{width, height}: {width: number; height: number},
) => {
	const stage = source.parentElement;
	if (!stage || stage.parentElement !== root || root.childElementCount !== 1)
		return null;
	const box = stage.getBoundingClientRect();
	if (
		box.left !== 0 ||
		box.top !== 0 ||
		box.width !== width ||
		box.height !== height ||
		root.offsetWidth !== width ||
		root.offsetHeight !== height
	)
		return null;
	const style = getComputedStyle(stage);
	if (
		!/^rgba?\(/.test(style.backgroundColor) ||
		style.backgroundColor === 'rgba(0, 0, 0, 0)' ||
		style.transitionDuration !== '0s' ||
		stage.getAnimations().length > 0 ||
		style.backgroundImage !== 'none' ||
		style.borderRadius !== '0px' ||
		style.backgroundClip !== 'border-box' ||
		style.visibility !== 'visible' ||
		style.willChange !== 'auto' ||
		createsStackingContext(stage)
	)
		return null;
	let painted = false;
	for (const child of stage.children) {
		if (child === source) continue;
		const overlay = getComputedStyle(child);
		if (overlay.display === 'none') continue;
		if (
			overlay.position !== 'absolute' ||
			overlay.zIndex !== 'auto' ||
			overlay.visibility !== 'visible' ||
			createsStackingContext(child)
		)
			return null;
		const rect = child.getBoundingClientRect();
		if (
			rect.width &&
			rect.height &&
			rect.right > 0 &&
			rect.bottom > 0 &&
			rect.left < width &&
			rect.top < height &&
			overlay.backgroundColor.startsWith('rgb(') &&
			(rect.bottom <= fit.destY ||
				rect.top >= fit.destY + fit.destHeight ||
				rect.right <= fit.destX ||
				rect.left >= fit.destX + fit.destWidth)
		)
			painted = true;
	}

	return {
		stage,
		color: style.backgroundColor,
		letterbox: painted && style.backgroundColor.startsWith('rgb('),
	};
};

// Only remove the backdrop while drawing the fitted bitmap. Restore the
// original shorthand when possible and preserve unrelated authored edits.
const hideBackground = (stage: HTMLElement) => {
	const {style} = stage;
	const before = stage.getAttribute('style');
	const color = style.backgroundColor;
	const priority = style.getPropertyPriority('background-color');
	style.setProperty('background-color', 'transparent', 'important');
	const temporary = stage.getAttribute('style');
	return () => {
		if (stage.getAttribute('style') === temporary) {
			if (before === null) stage.removeAttribute('style');
			else stage.setAttribute('style', before);
		} else if (
			style.backgroundColor === 'transparent' &&
			style.getPropertyPriority('background-color') === 'important'
		) {
			style.setProperty('background-color', color, priority);
		}
	};
};

// Keep the rounded bitmap at exactly one sample per output pixel. Applying
// a CSS transform to the in-flow canvas itself could paint it above a caption.
// An inline SVG scales the inner bitmap within the same in-flow box instead.
const fractionalViewport = (
	canvas: HTMLCanvasElement,
	width: number,
	height: number,
	scale: number,
) => {
	const doc = canvas.ownerDocument;
	const ns = 'http://www.w3.org/2000/svg';
	const svg = doc.createElementNS(ns, 'svg');
	const content = doc.createElementNS(ns, 'foreignObject');
	// Isolate the temporary viewport from icon styles, including rules
	// like svg canvas that now apply to the cloned canvas.
	// Its bitmap already includes the fit and needs only the used box size.
	canvas.removeAttribute('style');
	for (const node of [svg, content, canvas]) {
		node.style.setProperty('all', 'initial', 'important');
		node.style.setProperty('display', 'block', 'important');
		node.style.setProperty('width', width + 'px', 'important');
		node.style.setProperty('height', height + 'px', 'important');
		node.style.setProperty('overflow', 'visible', 'important');
	}

	content.style.setProperty('transform-origin', '0 0', 'important');
	content.style.setProperty(
		'transform',
		`scale(${canvas.width / (width * scale)},${canvas.height / (height * scale)})`,
		'important',
	);
	content.append(canvas);
	svg.append(content);
	return svg;
};

// Chromium 158/159 can record the unfitted bitmap at the layer origin
// instead of the CSS object rectangle in drawElementImage(). Fit the pixels
// once at output resolution and give the leaf its own paint transform.
export const prepareFittedCanvases = (
	element: HTMLElement,
	scale: number,
	mode: 'all' | 'video' | 'scaled-video',
) => {
	const originals = new Map<HTMLCanvasElement, HTMLCanvasElement>();
	const viewports = new Map<HTMLCanvasElement, SVGSVGElement>();
	const siblings = new Map<Element, string>();
	const flexContainers: HTMLElement[] = [];
	const bounds = new Map<Element, DOMRect>();
	const gridTracks = new Map<Element, string>();
	const outer = element.closest('canvas');
	const retained = new Map<HTMLCanvasElement, () => void>();
	let restoreBackground: (() => void) | null = null;
	const restore = () => {
		restoreBackground?.();
		restoreBackground = null;
		for (const reset of retained.values()) reset();
		retained.clear();
		for (const [proxy, source] of originals) {
			const replacement = viewports.get(proxy) ?? proxy;
			if (replacement.parentNode && !source.parentNode)
				replacement.replaceWith(source);
			else replacement.remove();
			proxy.width = 0;
			proxy.height = 0;
		}

		originals.clear();
		viewports.clear();
	};

	try {
		const selector =
			mode === 'all'
				? 'canvas'
				: 'canvas.' + Internals.OBJECTFIT_CONTAIN_CLASS_NAME;
		for (const source of element.querySelectorAll<HTMLCanvasElement>(
			selector,
		)) {
			if (
				!source.width ||
				!source.height ||
				(source as HTMLCanvasElement & {layoutSubtree?: boolean})
					.layoutSubtree ||
				source.getAttribute('content') === 'drawable' ||
				source.hasChildNodes() ||
				source.parentElement?.closest('canvas') !== outer
			)
				continue;
			const style = getComputedStyle(source);
			const objectFit = parseObjectFit(style.objectFit);
			// @remotion/media draws decoded frames into 2D canvases. Avoid
			// probing arbitrary canvases with getContext(), which can lock
			// an uninitialized canvas into the wrong rendering mode.
			const video = source.classList.contains(
				Internals.OBJECTFIT_CONTAIN_CLASS_NAME,
			);
			// CSS zoom affects the painted size outside the transform matrix.
			const scaledVideo = mode === 'scaled-video';
			const intrinsicZoom =
				scaledVideo && objectFit === 'none' ? source.currentCSSZoom : 1;
			const outputScale =
				scale * (video && !scaledVideo ? (source.currentCSSZoom ?? 1) : 1);
			if (
				(objectFit === 'fill' && !video) ||
				// Intrinsic-size video still shrinks when the effective scale is below 1.
				(objectFit === 'none' &&
					(!video || outputScale * intrinsicZoom >= 1)) ||
				style.display === 'none'
			)
				continue;
			const {box, matrix} = getLayoutBox(source, element);
			const borderX =
				parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
			const borderY =
				parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
			const insetX =
				borderX +
				parseFloat(style.borderRightWidth) +
				parseFloat(style.paddingRight);
			const insetY =
				borderY +
				parseFloat(style.borderBottomWidth) +
				parseFloat(style.paddingBottom);
			const borderBox = style.boxSizing === 'border-box';
			const width = scaledVideo
				? box.width
				: parseFloat(style.width) - (borderBox ? insetX : 0);
			const height = scaledVideo
				? box.height
				: parseFloat(style.height) - (borderBox ? insetY : 0);
			if (!(width > 0 && height > 0 && box.width > 0 && box.height > 0))
				continue;
			const left = box.left + borderX;
			const top = box.top + borderY;
			const fit = calculateObjectFit({
				objectFit,
				objectPosition: style.objectPosition,
				containerSize: {left, top, width, height},
				intrinsicSize:
					intrinsicZoom === 1
						? source
						: {
								width: source.width * intrinsicZoom,
								height: source.height * intrinsicZoom,
							},
				snapOrigin: {left, top},
			});
			// With object-fit: none the intrinsic dimensions participate in layout.
			// Convert only the source crop back to decoded pixels.
			if (intrinsicZoom !== 1) {
				fit.sourceX /= intrinsicZoom;
				fit.sourceY /= intrinsicZoom;
				fit.sourceWidth /= intrinsicZoom;
				fit.sourceHeight /= intrinsicZoom;
			}

			const w = Math.round(left + width) - Math.round(left);
			const h = Math.round(top + height) - Math.round(top);
			if (w <= 0 || h <= 0) continue;
			// Preserve source detail through cumulative CSS scale and rotation.
			// Bound the extra resolution by the source pixels in the fitted crop.
			const densityX = fit.destWidth ? fit.sourceWidth / fit.destWidth : 1;
			const densityY = fit.destHeight ? fit.sourceHeight / fit.destHeight : 1;
			const scaleX = Math.max(
				outputScale,
				Math.min(densityX, outputScale * Math.hypot(matrix.a, matrix.b)),
			);
			const scaleY = Math.max(
				outputScale,
				Math.min(densityY, outputScale * Math.hypot(matrix.c, matrix.d)),
			);
			const pixelWidth = Math.ceil(w * scaleX);
			const pixelHeight = Math.ceil(h * scaleY);
			// drawElementImage may sample a reduced video directly without
			// the filtering used by normal page paint, even on integer edges.
			// A cover crop may enlarge the decoded frame even in a reduced
			// export. The fractional viewport still needs its own sampling grid.
			const eighthScale =
				scale < 1 &&
				Number.isInteger(scale * 8) &&
				!Number.isInteger(scale * 4);
			const atOrigin = style.position === 'static' && left === 0 && top === 0;
			const supportsViewport =
				video &&
				atOrigin &&
				// The SVG viewport uses export coordinates and does not inherit
				// the replaced canvas's CSS zoom. Keep the zoomed canvas proxy.
				outputScale === scale &&
				(pixelWidth !== w * scale || pixelHeight !== h * scale) &&
				(Number.isInteger(scale * 4) || eighthScale) &&
				matrix.isIdentity &&
				style.display === 'block' &&
				width === w &&
				height === h &&
				!insetX &&
				!insetY &&
				style.imageRendering === 'auto' &&
				style.margin === '0px' &&
				style.visibility === 'visible' &&
				style.backgroundImage === 'none' &&
				style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
				style.boxShadow === 'none' &&
				style.outlineStyle === 'none' &&
				style.borderRadius === '0px' &&
				!createsStackingContext(source);
			const fractionalCrop =
				eighthScale && supportsViewport && objectFit === 'cover';
			const reduceVideo =
				video && (densityX > scaleX || densityY > scaleY || fractionalCrop);
			if ((mode === 'video' || objectFit === 'fill') && !reduceVideo) continue;
			// A clone loses Web Animations, including paused effects. Leave the
			// aligned canvas in place or let the DOM composer handle the crop.
			const animatedVideo = reduceVideo && source.getAnimations().length > 0;
			if (animatedVideo && !fit.pixelAligned) {
				throw new Error('Cannot replace an animated video canvas');
			}

			// A fitted bitmap at the layer origin needs no paint transform.
			// Adding one would lift static video above a positioned sibling.
			// Off-origin canvases still need it or Chrome can paint at (0, 0).
			const keepInFlow = reduceVideo && atOrigin;
			// A new transform can lift an in-flow canvas above earlier positioned siblings
			// or later in-flow siblings.
			// Leave those scenes to the DOM composer instead of changing paint order.
			if (
				!keepInFlow &&
				style.position === 'static' &&
				!createsStackingContext(source)
			) {
				for (
					let node: Node | null = source;
					node && node !== element;
					node = node.parentNode
				) {
					if (node.previousSibling || node.nextSibling)
						throw new Error(
							'Fitting an in-flow canvas could change paint order',
						);
				}
			}

			// A context can exist even if Chromium silently fails to allocate its pixels.
			// Use the DOM composer's scratch limits before creating a proxy.
			if (
				!(pixelWidth > 0 && pixelHeight > 0) ||
				pixelWidth > 16384 ||
				pixelHeight > 16384 ||
				pixelWidth * pixelHeight > 16 * 1024 ** 2
			) {
				throw new Error('Fitted canvas exceeds the capture size limit');
			}

			const centeredBitmap =
				fit.destX - Math.round(left) === (w - source.width) / 2 &&
				fit.destY - Math.round(top) === (h - source.height) / 2 &&
				fit.sourceWidth === source.width &&
				fit.sourceHeight === source.height &&
				fit.destWidth === source.width &&
				fit.destHeight === source.height;
			// A WebGL canvas may still be presented after its drawing buffer has
			// cleared. Preserve the paint record for aligned images. Chromium can
			// smooth enlarged pixel art even with image-rendering: pixelated.
			if (
				animatedVideo ||
				(!reduceVideo &&
					(centeredBitmap ||
						(fit.pixelAligned &&
							(style.imageRendering !== 'pixelated' ||
								(fit.sourceWidth === fit.destWidth &&
									fit.sourceHeight === fit.destHeight)))))
			) {
				if (!keepInFlow && style.translate === 'none') {
					const {style: inline} = source;
					const {translate} = inline;
					const priority = inline.getPropertyPriority('translate');
					const hadStyle = source.hasAttribute('style');
					retained.set(source, () => {
						if (
							inline.translate !== '0px' ||
							inline.getPropertyPriority('translate') !== 'important'
						)
							return;
						inline.setProperty('translate', translate, priority);
						if (!hadStyle && !inline.length) source.removeAttribute('style');
					});
				}

				continue;
			}

			const proxy = source.cloneNode(false) as HTMLCanvasElement;
			originals.set(proxy, source);
			proxy.width = pixelWidth;
			proxy.height = pixelHeight;
			proxy.style.setProperty('width', style.width, 'important');
			proxy.style.setProperty('height', style.height, 'important');
			// The used size already includes any flex growth or shrinkage.
			proxy.style.setProperty('flex', 'none', 'important');
			proxy.style.setProperty('object-fit', 'fill', 'important');
			proxy.style.setProperty('object-position', '50% 50%', 'important');
			if (!keepInFlow && style.translate === 'none')
				proxy.style.setProperty('translate', '0px', 'important');
			// A percentage-sized canvas can contribute its intrinsic width to
			// shrink-to-fit ancestors even when its own used width stays unchanged.
			const fractional = reduceVideo && supportsViewport;
			if (fractional) {
				viewports.set(proxy, fractionalViewport(proxy, w, h, scale));
				// Replacing a canvas can invalidate canvas + .caption without
				// moving any boxes. Measure each sibling group only once.
				if (source.parentElement && !siblings.has(source)) {
					for (const child of source.parentElement.children) {
						siblings.set(child, siblingPaint(child));
					}
				}
			}

			bounds.set(viewports.get(proxy) ?? proxy, source.getBoundingClientRect());
			for (
				let ancestor: HTMLElement | null = source.parentElement;
				ancestor && !bounds.has(ancestor);
				ancestor = ancestor.parentElement
			) {
				bounds.set(ancestor, ancestor.getBoundingClientRect());
				const layout = getComputedStyle(ancestor);
				// Freezing a flex item can redistribute free space among its
				// siblings without changing the item or its container.
				if (layout.display === 'flex' || layout.display === 'inline-flex') {
					flexContainers.push(ancestor);
				}

				// Freezing a stretched item's width can redistribute auto tracks
				// without moving the canvas or resizing the grid itself.
				if (layout.display === 'grid' || layout.display === 'inline-grid') {
					gridTracks.set(ancestor, getGridTracks(layout));
				}

				if (ancestor === element) break;
			}

			const context = proxy.getContext('2d');
			if (!context) throw new Error('Cannot create a fitted canvas');
			if (fractional) {
				const backdrop = getVideoBackground(element, source, fit, {
					width: w,
					height: h,
				});
				let paintBackground: () => void = () => undefined;
				if (backdrop) {
					context.fillStyle = backdrop.color;
					if (
						(objectFit === 'contain' || objectFit === 'none') &&
						backdrop.letterbox
					) {
						paintBackground = () => {
							if (pixelWidth !== w * scale)
								context.fillRect(pixelWidth - 1, 0, 1, pixelHeight);
							if (pixelHeight !== h * scale)
								context.fillRect(0, pixelHeight - 1, pixelWidth, 1);
						};
					} else if (
						Number.isInteger(scale * 2) &&
						(objectFit === 'cover' || objectFit === 'fill') &&
						fit.destX === 0 &&
						fit.destY === 0 &&
						fit.destWidth === w &&
						fit.destHeight === h
					) {
						// At half-pixel scales, sample and blend in one draw. Rounding the
						// interpolated bitmap to RGBA8 before compositing can change a channel.
						paintBackground = () =>
							context.fillRect(0, 0, w * scale, h * scale);
						restoreBackground = hideBackground(backdrop.stage);
					}
				}

				paintBackground();
				context.scale(scale, scale);
				if (
					drawCanvasAtFractionalEdges(context, source, fit, {
						repaint: paintBackground,
						integral: false,
					})
				)
					continue;
			} else {
				context.scale(proxy.width / w, proxy.height / h);
			}

			context.imageSmoothingEnabled = style.imageRendering !== 'pixelated';
			// An integral output size can still put a letterbox edge between
			// device pixels. Sample in layer coordinates only for an unshifted
			// bitmap whose backing store already matches the export scale.
			if (
				keepInFlow &&
				matrix.isIdentity &&
				scale < 1 &&
				pixelWidth === w * scale &&
				pixelHeight === h * scale &&
				drawCanvasAtFractionalEdges(
					context,
					source,
					fit,
					eighthScale ? {repaint: null, integral: true} : null,
				)
			)
				continue;
			if (fit.destWidth && fit.destHeight)
				context.drawImage(
					source,
					fit.sourceX,
					fit.sourceY,
					fit.sourceWidth,
					fit.sourceHeight,
					fit.destX - Math.round(left),
					fit.destY - Math.round(top),
					fit.destWidth,
					fit.destHeight,
				);
		}

		// Finish all measurements before changing the live layout.
		for (const container of flexContainers) {
			// Boxless wrappers contribute their children directly to flex layout.
			const items = Array.from(container.children);
			for (const child of items) {
				if (getComputedStyle(child).display === 'contents') {
					for (const nested of child.children) items.push(nested);
					continue;
				}

				bounds.set(child, child.getBoundingClientRect());
			}
		}

		for (const canvas of retained.keys())
			canvas.style.setProperty('translate', '0px', 'important');
		for (const [proxy, source] of originals) {
			bounds.delete(source);
			source.replaceWith(viewports.get(proxy) ?? proxy);
		}

		for (const [child, before] of siblings) {
			if (child.parentElement && siblingPaint(child) !== before)
				throw new Error('Fitting a canvas changed sibling paint');
		}

		for (const [grid, tracks] of gridTracks) {
			const layout = getComputedStyle(grid);
			if (getGridTracks(layout) !== tracks)
				throw new Error('Fitting a canvas changed the capture grid');
		}

		for (const [node, before] of bounds) {
			const after = node.getBoundingClientRect();
			if (
				before.x !== after.x ||
				before.y !== after.y ||
				before.width !== after.width ||
				before.height !== after.height
			)
				throw new Error('Fitting a canvas changed the capture layout');
		}

		if (mode === 'scaled-video') {
			// Only the temporary canvas is snapped. Stretching its fitted pixels
			// back to a fractional CSS box resamples every row of the frame.
			for (const proxy of originals.keys()) {
				const zoom = proxy.currentCSSZoom;
				proxy.style.setProperty(
					'width',
					proxy.width / zoom + 'px',
					'important',
				);
				proxy.style.setProperty(
					'height',
					proxy.height / zoom + 'px',
					'important',
				);
			}
		}

		return {[Symbol.dispose]: restore};
	} catch (error) {
		restore();
		throw error;
	}
};
