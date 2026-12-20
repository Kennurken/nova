/** Tab icons drawn for Nova: a door plate, a week, a trend, more. 24 px grid, 1.9 px stroke. */
import Svg, { Circle, Path, Rect } from "react-native-svg";

export type IconName = "today" | "schedule" | "grades" | "more";

export function Icon({ name, color, size = 24 }: { name: IconName; color: string; size?: number }) {
  const line = {
    stroke: color,
    strokeWidth: 1.9,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    fill: "none",
  } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === "today" ? (
        <>
          <Rect x={5} y={3} width={14} height={18} rx={2} {...line} />
          <Path d="M9 8h6M9 12h3" {...line} />
          <Circle cx={15.4} cy={14.6} r={1.2} fill={color} />
        </>
      ) : null}
      {name === "schedule" ? (
        <>
          <Rect x={3.5} y={5} width={17} height={15.5} rx={2} {...line} />
          <Path d="M3.5 10h17M8 3v4M16 3v4M12 10v10.5" {...line} />
        </>
      ) : null}
      {name === "grades" ? <Path d="M4 4v16h16M8 15l3.5-4.5 3 2.5L19.5 7" {...line} /> : null}
      {name === "more"
        ? [5, 12, 19].map((x) => <Circle key={x} cx={x} cy={12} r={1.9} fill={color} />)
        : null}
    </Svg>
  );
}
