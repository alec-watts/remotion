// A single color can be composited as a solid quad. A partial opaque
// paint over a backing color requires an actual raster layer instead.
const hasPartialPaint = (element: HTMLElement, box: DOMRect) => {
	let painted = false;
	for (const child of element.children) {
		const style = getComputedStyle(child);
		if (child === element.firstElementChild)
			console.log(
				'PAINT',
				JSON.stringify({
					box: box.toJSON(),
					live: element.getBoundingClientRect().toJSON(),
					child: child.getBoundingClientRect().toJSON(),
					visible: getComputedStyle(element).visibility,
					display: style.display,
					visibility: style.visibility,
					opacity: style.opacity,
					color: style.backgroundColor,
					clip: style.clipPath,
					mask: style.maskImage,
				}),
			);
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
		Math.abs(layerScale * m.m44 - scale) > 0.000001
	)
		return;
	const width = dimensions.width * layerScale;
	const height = dimensions.height * layerScale;
	const left = Math.round((dimensions.left - layerRect.left) * layerScale);
	const top = Math.round((dimensions.top - layerRect.top) * layerScale);
	if (!Number.isInteger(width) || !Number.isInteger(height)) return;
	console.log(
		'TRACE',
		left,
		top,
		width,
		height,
		computedStyle.backgroundClip,
		computedStyle.borderRadius,
		computedStyle.clipPath,
		hasPartialPaint(element, dimensions),
	);
	// The compositor rounds layer allocations out at float precision, even
	// when the CSS layout rect rounds to an exact integer. Only the opaque
	// backing fills this extra texel. Stretching the content moves every edge.
	const density = Math.fround(1 / Math.fround(m.m44)) * scale;
	const w = Math.ceil(Math.fround(dimensions.width * density));
	const h = Math.ceil(Math.fround(dimensions.height * density));
	if (w === width && h === height) return;
	if (
		computedStyle.visibility !== 'visible' ||
		computedStyle.backgroundClip !== 'border-box' ||
		computedStyle.backgroundImage !== 'none' ||
		!computedStyle.backgroundColor.startsWith('rgb(') ||
		computedStyle.borderRadius !== '0px' ||
		computedStyle.clipPath !== 'none' ||
		!hasPartialPaint(element, dimensions)
	)
		return;
	context.save();
	context.resetTransform();
	context.globalCompositeOperation = 'destination-over';
	context.fillStyle = computedStyle.backgroundColor;
	context.fillRect(left, top, w, h);
	context.restore();
};
