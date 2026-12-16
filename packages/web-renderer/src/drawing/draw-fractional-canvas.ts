import type {ObjectFitResult} from './calculate-object-fit';

// Chrome clips the fitted image to the enclosing device pixels of the
// content box. The bitmap itself covers pixel centers in [start, end).
const getCanvasSpans = ({
	start,
	length,
	origin,
	size,
	sourceSize,
}: {
	start: number;
	length: number;
	origin: number;
	size: number;
	sourceSize: number;
}) => {
	const end = start + length;
	const from = origin < start ? Math.floor(start) : Math.ceil(start - 0.5);
	const to = origin + size > end ? Math.ceil(end) : Math.ceil(end - 0.5);
	const first = Math.min(to, Math.max(from, Math.ceil(origin)));
	const last = Math.max(first, Math.min(to, Math.floor(origin + size)));

	// drawImage antialiases partial pixels against the background. Sample
	// these edge pixels separately at their centers, clamped to the source.
	const edge = (pixel: number) => ({
		interior: false,
		clip: pixel,
		length: 1,
		source: Math.max(
			0,
			Math.min(
				sourceSize - 1,
				((pixel + 0.5 - origin) * sourceSize) / size - 0.5,
			),
		),
		sourceSize: 1,
		origin: pixel,
		size: 1,
	});
	const spans = [];
	if (from < first) spans.push(edge(from));
	if (first < last)
		spans.push({
			interior: true,
			clip: first,
			length: last - first,
			source: 0,
			sourceSize,
			origin,
			size,
		});
	if (last < to) spans.push(edge(last));
	return spans;
};

export const drawCanvasAtFractionalEdges = (
	ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
	canvas: HTMLCanvasElement,
	fit: ObjectFitResult,
	viewport: {repaint: (() => void) | null; integral: boolean} | null,
) => {
	const m = ctx.getTransform();
	// Only the isolated video viewport can repaint partially covered edges
	// at eighth scales without clearing pixels from earlier layers.
	const precision = viewport && m.a < 1 ? 8 : 4;
	if (
		m.a !== m.d ||
		m.a <= 0 ||
		Number.isInteger(m.a) ||
		!Number.isInteger(m.a * precision) ||
		m.b !== 0 ||
		m.c !== 0 ||
		!ctx.imageSmoothingEnabled ||
		ctx.filter !== 'none' ||
		ctx.globalCompositeOperation !== 'source-over' ||
		ctx.shadowColor !== 'rgba(0, 0, 0, 0)'
	) {
		return false;
	}

	// Match the canvas float32 coordinates after applying the layer offset.
	const x = Math.fround(m.a * fit.destX + m.e);
	const y = Math.fround(m.d * fit.destY + m.f);
	const width = m.a * fit.destWidth;
	const height = m.d * fit.destHeight;
	const edges = [x, y, x + width, y + height];
	if (
		edges.every(Number.isInteger) ||
		!edges.every((edge) => Number.isInteger(edge * precision))
	) {
		return false;
	}

	const originX = Math.fround(m.a * fit.bitmap.x + m.e);
	const originY = Math.fround(m.d * fit.bitmap.y + m.f);
	const fullWidth = fit.bitmap.width * m.a;
	const fullHeight = fit.bitmap.height * m.d;

	const columns = getCanvasSpans({
		start: x,
		length: width,
		origin: originX,
		size: fullWidth,
		sourceSize: canvas.width,
	});
	const rows = getCanvasSpans({
		start: y,
		length: height,
		origin: originY,
		size: fullHeight,
		sourceSize: canvas.height,
	});
	// On an isolated bitmap, clipping the draw before sampling can change
	// interpolation across the entire frame. Paint the fitted image under the
	// original scale first, then replace the partially covered edges. Never
	// clear existing content when painting into the shared DOM composer.
	const innerX = columns.find((column) => column.interior);
	const innerY = rows.find((row) => row.interior);
	const eighthScale = !Number.isInteger(m.a * 4);
	const croppedAtOrigin = (originX < 0 || originY < 0) && x === 0 && y === 0;
	const unclipped =
		viewport &&
		innerX &&
		innerY &&
		((eighthScale && (viewport.integral || croppedAtOrigin)) ||
			(m.a > 1 && m.a % 1 === 0.5 && width % 1 === 0.5 && height % 1 === 0.5));
	if (unclipped) {
		// A downscaled crop can be sampled directly in output coordinates.
		// Keep layout coordinates if the fit first enlarges the source, to
		// avoid a second rounding of the rescaled source rectangle.
		const devicePixels =
			eighthScale &&
			!viewport.integral &&
			croppedAtOrigin &&
			fit.bitmap.width <= canvas.width &&
			fit.bitmap.height <= canvas.height;
		ctx.save();
		try {
			if (devicePixels) ctx.resetTransform();
			ctx.drawImage(
				canvas,
				fit.sourceX,
				fit.sourceY,
				fit.sourceWidth,
				fit.sourceHeight,
				devicePixels ? x : fit.destX,
				devicePixels ? y : fit.destY,
				devicePixels ? width : fit.destWidth,
				devicePixels ? height : fit.destHeight,
			);
		} finally {
			ctx.restore();
		}

		const resetStrip = (left: number, top: number, w: number, h: number) => {
			if (!w || !h) return;
			ctx.save();
			try {
				ctx.resetTransform();
				ctx.clearRect(left, top, w, h);
				const area = new Path2D();
				area.rect(left, top, w, h);
				ctx.clip(area);
				viewport.repaint?.();
			} finally {
				ctx.restore();
			}
		};

		// Chrome samples the leading column of an origin-aligned bitmap
		// at its clamped texture edge. Keep that column on the clipped path.
		if (
			originX === 0 &&
			originY === 0 &&
			innerX.clip === 0 &&
			innerY.clip === 0 &&
			innerX.length > 1
		) {
			columns.unshift({...innerX, interior: false, length: 1});
			innerX.clip++;
			innerX.length--;
		}

		const right = innerX.clip + innerX.length;
		const bottom = innerY.clip + innerY.length;
		resetStrip(0, 0, ctx.canvas.width, innerY.clip);
		resetStrip(0, bottom, ctx.canvas.width, ctx.canvas.height - bottom);
		resetStrip(0, innerY.clip, innerX.clip, innerY.length);
		resetStrip(right, innerY.clip, ctx.canvas.width - right, innerY.length);
	}

	for (const column of columns) {
		for (const row of rows) {
			if (unclipped && column.interior && row.interior) continue;
			const clip = new Path2D();
			clip.rect(column.clip, row.clip, column.length, row.length);
			ctx.save();
			try {
				ctx.resetTransform();
				ctx.clip(clip);
				ctx.drawImage(
					canvas,
					column.source,
					row.source,
					column.sourceSize,
					row.sourceSize,
					column.origin,
					row.origin,
					column.size,
					row.size,
				);
			} finally {
				ctx.restore();
			}
		}
	}

	return true;
};
