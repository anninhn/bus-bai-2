/**
 * colors.js — Isochrone color gradient (12-stop).
 * Ported from Bài 1. Input: travel time in minutes (0–60, negative = unreachable).
 * Output: [r, g, b] in 0–1 range.
 */

export const COLOR_STOPS = [
    { t: 0,  r: 0.369, g: 0.310, b: 0.635 },  // #5E4FA2 purple
    { t: 10, r: 0.369, g: 0.310, b: 0.635 },
    { t: 15, r: 0.263, g: 0.498, b: 0.706 },  // #437FB4
    { t: 20, r: 0.337, g: 0.678, b: 0.682 },  // #56ADAE
    { t: 25, r: 0.537, g: 0.812, b: 0.647 },  // #89CFA5
    { t: 30, r: 0.745, g: 0.898, b: 0.631 },  // #BEE5A0
    { t: 35, r: 0.906, g: 0.961, b: 0.639 },  // #E7F5A3
    { t: 40, r: 0.996, g: 0.890, b: 0.584 },  // #FEE395
    { t: 45, r: 0.973, g: 0.557, b: 0.325 },  // #F88E53
    { t: 50, r: 0.910, g: 0.369, b: 0.286 },  // #E85E49
    { t: 55, r: 0.792, g: 0.196, b: 0.290 },  // #CA324A
    { t: 60, r: 0.620, g: 0.004, b: 0.259 },  // #9E0142
];

export const UNREACHABLE_COLOR = [0.18, 0.18, 0.22]; // #2E2E38

export function timeToColor(minutes) {
    if (minutes < 0) return UNREACHABLE_COLOR;

    const t = Math.max(0, Math.min(60, minutes));

    for (let i = 0; i < COLOR_STOPS.length - 1; i++) {
        const a = COLOR_STOPS[i], b = COLOR_STOPS[i + 1];
        if (t >= a.t && t <= b.t) {
            const f = (t - a.t) / (b.t - a.t);
            return [
                a.r + (b.r - a.r) * f,
                a.g + (b.g - a.g) * f,
                a.b + (b.b - a.b) * f,
            ];
        }
    }
    const last = COLOR_STOPS[COLOR_STOPS.length - 1];
    return [last.r, last.g, last.b];
}
