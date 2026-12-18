import {AbsoluteFill} from 'remotion';

const Component: React.FC = () => {
	return (
		<AbsoluteFill
			style={{
				justifyContent: 'center',
				alignItems: 'center',
				gap: 20,
				flexDirection: 'column',
			}}
		>
			<div
				style={{
					width: 100,
					height: 100,
					backgroundColor: 'lightblue',
					border: '5px solid blue',
					borderRadius: 20,
				}}
			/>
			<div
				style={{
					width: 100,
					height: 100,
					backgroundColor: 'lightgreen',
					border: '3px dashed green',
					borderRadius: 10,
				}}
			/>
			<div
				style={{
					width: 100,
					height: 100,
					backgroundColor: 'lightyellow',
					border: '2px dotted orange',
				}}
			/>
		</AbsoluteFill>
	);
};

export const border = {
	component: Component,
	id: 'border',
	width: 200,
	height: 400,
	fps: 25,
	durationInFrames: 1,
} as const;

const styles = [
	'double',
	'ridge',
	'groove',
	'inset',
	'outset',
	'dashed',
	'dotted',
	'solid',
] as const;
export const styledBorders = {
	id: 'styled-borders',
	width: 640,
	height: 320,
	fps: 25,
	durationInFrames: 1,
	component: () => (
		<AbsoluteFill>
			{styles.map((borderStyle, i) => (
				<div
					key={borderStyle}
					style={{
						position: 'absolute',
						left: (i % 4) * 160 + 20,
						top: Math.floor(i / 4) * 160 + 20,
						width: 120,
						height: 120,
						boxSizing: 'border-box',
						borderStyle,
						borderWidth: 9,
						borderColor: '#2558c5',
						borderRadius: borderStyle === 'solid' ? '36px 8px / 12px 28px' : 0,
						backgroundImage:
							borderStyle === 'double'
								? 'linear-gradient(40deg, #eed, #eb6)'
								: 'none',
						backgroundColor: '#fcdca6',
					}}
				/>
			))}
		</AbsoluteFill>
	),
};
