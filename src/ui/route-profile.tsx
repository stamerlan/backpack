/* Elevation and slope profile for one route's track, drawn with uPlot. uPlot
 * owns everything inside the host element, so the chart is built once the
 * host has been laid out and driven imperatively after that. Hovering a
 * sample reports it so the spot can be echoed on the map.
 *
 * Properties:
 *   - track: The route's sampled points, from the start of the route.
 *   - flags: The markers the route passes.
 *   - on_hover: Reports the sample under the cursor.
 *   - on_leave: Reports that the cursor has left the chart.
 *   - ref: Receives the handle that moves the cursor.
 *
 * State:
 *   - profile: The chart, the data behind it and the callbacks its uPlot
 *     plugin reaches for. A ref, because React renders none of it and must
 *     not re-render when it changes.
 */
import {
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import "./route-profile.css";
import { dist_str, elev_str, to_dist, to_elev, unit_system } from "./i18n";
import { DarkTheme } from "./theme";
import type { TrackPoint } from "./route-map";
import type { UnitSystem } from "./i18n";

/* Fixed chart height, in px. */
const PROFILE_H = 160;

/* Space above the chart for the flags, in px. */
const FLAGS_H = 30;

/* A marker above the chart, with a line down to where the route passes it. */
export interface ProfileFlag {
  dist_m: number;   /* distance from route start, meters */
  icon: string;
  label: string;
  opened: boolean;  /* whether the details of the marker are open */
  on_click: () => void;
}

/* Puts the cursor on the sample with this index, null to hide it. */
export interface RouteProfileApi {
  set_cursor(index: number | null): void;
}

interface Profile {
  plot: uPlot | null;
  track: TrackPoint[];
  flags: ProfileFlag[];
  data: uPlot.AlignedData | null;
  width: number;
  height: number;
  unit_system: UnitSystem;
  dark: boolean;
  t: TFunction;
  on_hover: (point: TrackPoint) => void;
  on_leave: () => void;
}

function fmt_eta(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}`;
}

/* Follows the cursor: moves the readout box and reports the sample under it.
 * The box flips to the other side of the cursor rather than overflow.
 */
function cursor_plugin(profile: Profile): uPlot.Plugin {
  let tip: HTMLDivElement;
  return {
    hooks: {
      init: (u) => {
        tip = document.createElement("div");
        tip.className = "route-profile-tip";
        tip.hidden = true;
        u.over.appendChild(tip);

        u.over.addEventListener("mouseleave", () => {
          tip.hidden = true;
          profile.on_leave();
        });
      },
      setCursor: (u) => {
        const i = u.cursor.idx;
        if (i == null) {
          tip.hidden = true;
          profile.on_leave();
          return;
        }
        const p = profile.track[i];
        if (p === undefined)
          return;
        tip.hidden = false;
        tip.innerHTML =
          `<b>${dist_str(p.dist_m)}</b>` +
          `<span>${profile.t("route_profile.eta", {
            time: fmt_eta(p.dur_s),
          })}</span>` +
          `<span>${elev_str(p.elev_m)}</span>` +
          `<span>${p.slope.toFixed(1)} %</span>`;

        const left = u.valToPos(to_dist(p.dist_m), "x"); /* css px in over */
        const gap = 32;
        const tw = tip.offsetWidth;
        const over_w = u.over.clientWidth;
        let x = left + gap;   /* default: right of the cursor */
        if (x + tw > over_w)  /* would overflow: flip to left */
          x = left - gap - tw;
        if (x < 0)            /* clamp at the left edge */
          x = 0;
        tip.style.transform = `translateX(${x}px)`;
        profile.on_hover(p);
      },
    },
  };
}

/* Keeps the flags over the places they stand for, also while zoomed in. */
function flags_plugin(profile: Profile): uPlot.Plugin {
  let box: HTMLDivElement;
  return {
    hooks: {
      init: (u) => {
        box = document.createElement("div");
        u.over.appendChild(box);
        /* A press on the chart starts a selection to zoom into. */
        box.addEventListener("mousedown", (event) => event.stopPropagation());
      },
      draw: (u) => {
        const { min, max } = u.scales.x!;
        box.replaceChildren(...profile.flags.flatMap((flag) => {
          const x = to_dist(flag.dist_m);
          if (x < min! || x > max!)
            return [];
          const el = document.createElement("button");
          el.type = "button";
          el.className = "route-profile-flag";
          el.classList.toggle("opened", flag.opened);
          el.title = flag.label;
          el.setAttribute("aria-label", flag.label);
          el.style.left = `${u.valToPos(x, "x")}px`;
          el.innerHTML =
            '<span class="marker-dot"><svg width="14" height="14" ' +
            `aria-hidden="true"><use href="icons/${flag.icon}.svg#icon" />` +
            "</svg></span>";
          el.addEventListener("click", flag.on_click);
          return [el];
        }));
      },
    },
  };
}

function options(
  host: HTMLDivElement, profile: Profile, width: number, height: number,
): uPlot.Options {
  const token = (name: string): string =>
    getComputedStyle(host).getPropertyValue(name).trim();
  const font_family =
    token("--fontFamilyBase") || "system-ui, sans-serif";

  const label_font = `11px ${font_family}`;
  const label_color = token("--colorNeutralForeground3"); /* subtle grey */
  const grid_color = token("--colorNeutralStroke2");
  const imperial = profile.unit_system === "imperial";
  /* The x scale is drawn in the large unit; its zero end is tagged with the
   * small one, matching how the badges read the same track. */
  const near_unit = profile.t(imperial ? "units.ft" : "units.m");
  const far_unit = profile.t(imperial ? "units.mi" : "units.km");
  const elev_color = token("--colorBrandStroke1");
  const slope_color = token("--colorPaletteGreenForeground1");
  const elev_fill = `color-mix(in srgb, ${elev_color} 15%, transparent)`;

  return {
    width,
    height,
    padding: [() => profile.flags.length > 0 ? FLAGS_H : 12, 8, 0, 8],
    legend: { show: false },
    scales: { x: { time: false } },
    cursor: {
      x: true,
      y: false,
      points: { size: 7 },
      move: (u, left, top) => {
        if (left < 0) /* mouse leaving: let it go off */
          return [left, top];
        const idx = u.posToIdx(left); /* nearest sample */
        const snapped = u.valToPos(u.data[0]![idx]!, "x");
        return [snapped, top];
      },
    },
    axes: [
      {
        values: (_u, splits) => splits.map((v, idx, all) => {
          if (idx === 0)
            return `${v} ${near_unit}`;
          if (idx === all.length - 1)
            return `${v} ${far_unit}`;
          return `${v}`;
        }),
        font: label_font,
        stroke: label_color,
        grid: { stroke: grid_color },
        ticks: { stroke: grid_color },
      },
      {
        scale: "m",
        side: 3,
        font: label_font,
        stroke: label_color,
        grid: { stroke: grid_color },
        ticks: { stroke: grid_color },
      },
      {
        scale: "%",
        side: 1,
        font: label_font,
        stroke: label_color,
        grid: { show: false },
        ticks: { stroke: grid_color },
        values: (_u, splits) => splits.map((s) => `${s}%`),
      },
    ],
    series: [
      {},
      {
        label: profile.t("route_profile.elevation"),
        scale: "m",
        stroke: elev_color,
        width: 2.5,
        fill: elev_fill,
        points: { show: false },
      },
      {
        label: profile.t("route_profile.slope"),
        scale: "%",
        stroke: slope_color,
        width: 1,
        points: { show: false },
      },
    ],
    plugins: [cursor_plugin(profile), flags_plugin(profile)],
  };
}

/* The only place that sizes the plot: builds once, resizes after. */
function sync(host: HTMLDivElement, profile: Profile): void {
  if (profile.data === null)
    return;

  const w = Math.floor(host.clientWidth);
  const h = Math.floor(host.clientHeight);
  if (!w || !h) /* not laid out yet: a later observer tick retries */
    return;

  if (profile.plot === null) {
    profile.width = w;
    profile.height = h;
    profile.plot = new uPlot(options(host, profile, w, h), profile.data, host);
    return;
  }
  if (w !== profile.width || h !== profile.height) {
    profile.width = w;
    profile.height = h;
    profile.plot.setSize({ width: w, height: h });
  }
}

export function RouteProfile(props: {
  track: TrackPoint[];
  flags: ProfileFlag[];
  on_hover: (point: TrackPoint) => void;
  on_leave: () => void;
  ref?: Ref<RouteProfileApi>;
}) {
  const { t } = useTranslation();
  const dark = useContext(DarkTheme);
  const host = useRef<HTMLDivElement>(null);
  const held = useRef<Profile | null>(null);
  const profile = held.current ??= {
    plot: null,
    track: [],
    flags: props.flags,
    data: null,
    width: 0,
    height: 0,
    unit_system: unit_system,
    dark,
    t,
    on_hover: props.on_hover,
    on_leave: props.on_leave,
  };

  /* The plugin runs long after this render, so keep it pointed at the
   * callbacks the card is handing over now.
   */
  profile.on_hover = props.on_hover;
  profile.on_leave = props.on_leave;

  useEffect(() => {
    const el = host.current;
    if (el === null)
      return;
    const observer = new ResizeObserver(() => sync(el, profile));
    observer.observe(el);
    return () => {
      observer.disconnect();
      profile.plot?.destroy();
      profile.plot = null;
    };
  }, []);

  useEffect(() => {
    const el = host.current;
    if (el === null)
      return;
    /* The plot fixes its axis labels and theme colors when built, so a new
     * unit system, theme or language needs a new one. i18next hands out a new
     * translator on every locale push and keeps it between them.
     */
    const stale = profile.unit_system !== unit_system ||
      profile.dark !== dark || profile.t !== t;
    profile.unit_system = unit_system;
    profile.dark = dark;
    profile.t = t;
    profile.track = props.track;
    profile.data = [
      props.track.map((p) => to_dist(p.dist_m)), /* x: km or mi   */
      props.track.map((p) => to_elev(p.elev_m)), /* elev: m or ft */
      props.track.map((p) => p.slope),           /* slope, %      */
    ];
    if (profile.plot && !stale) {
      profile.plot.setData(profile.data);
    } else {
      profile.plot?.destroy();
      profile.plot = null;
      requestAnimationFrame(() => sync(el, profile)); /* let layout settle */
    }
  }, [props.track, unit_system, dark, t]);

  useEffect(() => {
    profile.flags = props.flags;
    /* The first flag makes room above the chart, which only a new size does. */
    profile.plot?.setSize({ width: profile.width, height: profile.height });
  }, [props.flags]);

  useImperativeHandle(props.ref, () => ({
    set_cursor(index) {
      const { plot } = profile;
      if (plot === null)
        return;
      const { min, max } = plot.scales.x!;
      const x = index === null ? undefined : plot.data[0][index];
      /* Zoomed in, the chart would snap to the nearest sample it shows. */
      const shown = x !== undefined && x >= min! && x <= max!;
      plot.setCursor({ left: shown ? plot.valToPos(x, "x") : -10, top: 0 });
    },
  }), [profile]);

  return (
    <div ref={host} className="route-profile" style={{ height: PROFILE_H }} />
  );
}
