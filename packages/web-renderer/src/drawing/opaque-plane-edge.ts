import {withScaffoldVisible} from './with-scaffold-visible';
// A single color can be composited as a solid quad. A partial opaque
// paint over a backing color requires an actual raster layer instead.
const hasPartialPaint = (element: HTMLElement, box: DOMRect) => {
	let painted = false;
	for (const child of element.children) {
		const style = getComputedStyle(child);
		if (
			style.display === 'none' ||
			style.visibility !== 'visible' ||
			style.opacity === '0'
		)
			continue;
		const rect = child.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) continue;
		if (
			rect.left < box.left ||
			rect.top < box.top ||
			rect.right > box.right ||
			rect.bottom > box.bottom ||
			(rect.width === box.width && rect.height === box.height)
		)
			return false;
		if (
			style.backgroundColor.startsWith('rgb(') &&
			style.clipPath === 'none' &&
			style.maskImage === 'none'
		)
			painted = true;
	}

	return painted;
};

export const fillOpaquePlaneEdge = ({
	element,
	computedStyle,
	dimensions,
	layerRect,
	layerScale,
	scale,
	totalMatrix,
	context,
}: {
	element: HTMLElement | SVGElement;
	computedStyle: CSSStyleDeclaration;
	dimensions: DOMRect;
	layerRect: DOMRect;
	layerScale: number;
	scale: number;
	totalMatrix: DOMMatrix;
	context: OffscreenCanvasRenderingContext2D;
}) => {
	const m = totalMatrix;
	if (
		!(element instanceof HTMLElement) ||
		m.m44 <= 0 ||
		m.m44 >= 1 ||
		m.m14 !== 0 ||
		m.m24 !== 0 ||
		m.b !== 0 ||
		m.c !== 0 ||
		m.a !== 1 ||
		m.d !== 1 ||
		// Only use the aligned texture path's matrix serialization allowance.
		Math.abs(layerScale - scale / m.m44) *
			Math.max(dimensions.width, dimensions.height) >=
			0.001
	)
		return;
	const width = dimensions.width * layerScale;
	const height = dimensions.height * layerScale;
	const left = (dimensions.left - layerRect.left) * layerScale;
	const top = (dimensions.top - layerRect.top) * layerScale;
	if (
		Math.abs(left - Math.round(left)) >= 0.001 ||
		Math.abs(top - Math.round(top)) >= 0.001
	)
		return;
	if (!Number.isInteger(width) || !Number.isInteger(height)) return;
	// The compositor rounds layer allocations out at float precision, even
	// when the CSS layout rect rounds to an exact integer. Only the opaque
	// backing fills this extra texel. Stretching the content moves every edge.
	const density = Math.fround(1 / Math.fround(m.m44)) * scale;
	const w = Math.ceil(Math.fround(dimensions.width * density));
	const h = Math.ceil(Math.fround(dimensions.height * density));
	if (w <= width && h <= height) return;
	if (
		computedStyle.backgroundClip !== 'border-box' ||
		computedStyle.backgroundImage !== 'none' ||
		!computedStyle.backgroundColor.startsWith('rgb(') ||
		computedStyle.borderRadius !== '0px' ||
		computedStyle.clipPath !== 'none' ||
		!withScaffoldVisible(
			element,
			() =>
				computedStyle.visibility === 'visible' &&
				hasPartialPaint(element, dimensions),
		)
	)
		return;
	context.save();
	try {
		context.resetTransform();
		context.globalCompositeOperation = 'destination-over';
		context.fillStyle = computedStyle.backgroundColor;
		const x = Math.round(left);
		const y = Math.round(top);
		if (w > width) context.fillRect(x + width, y, w - width, h);
		if (h > height) context.fillRect(x, y + height, width, h - height);
	} finally {
		context.restore();
	}
};
