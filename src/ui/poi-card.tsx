/* The details of a point of interest, as far as OpenStreetMap has them. It is
 * shown over the map next to the marker, or in the sheet of a small window.
 *
 * Properties:
 *   - poi: The point to describe.
 *   - route_title: Title of the route the distances are for. Not used for a
 *     point that is not near any.
 *   - on_mark: Adds a marker of the user at the same place.
 *   - on_close: Closes the card.
 */
import { Button } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { dist_str, elev_str } from "./i18n";
import { icon } from "./icon";
import { poi_elev, poi_name, type MapPoi } from "./poi";
import "./poi-card.css";

/* Closer than this counts as on the route. */
export const ON_ROUTE_M = 10;

const OSM_TYPES = { n: "node", w: "way", r: "relation" };

/* The address as a link, or null when it is not one of a web page. Many are
 * entered without the scheme.
 */
function web_url(address: string | undefined): string | null {
  if (address === undefined || /^https?:\/\//i.test(address))
    return address ?? null;
  return /^[\w-]+(\.[\w-]+)+(\/|$)/.test(address)
    ? `https://${address}` : null;
}

/* The card of a place: what it is called and what kind of place it is. Without
 * on_close it has no button for that.
 */
export function CardHead(props: {
  icon: string;
  title: string;
  about: string;
  on_close?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="poi-card-head">
      <span className="poi-card-icon">{icon(props.icon, 18)}</span>
      <div className="poi-card-title">
        <h2>{props.title}</h2>
        <div>{props.about}</div>
      </div>
      {props.on_close && (
        <button
          type="button"
          className="icon-btn"
          title={t("poi.close")}
          aria-label={t("poi.close")}
          onClick={props.on_close}
        >
          {icon("close", 16)}
        </button>
      )}
    </div>
  );
}

/* How far a place is from a route. */
export function off_str(off_m: number, t: TFunction): string {
  return off_m < ON_ROUTE_M
    ? t("poi.on_route")
    : t("poi.off_route", { dist: elev_str(off_m) });
}

/* Where a place is along a route, and how far from it. */
export function CardPlace(props: { place: string; off_m: number | null }) {
  const { t } = useTranslation();
  const { off_m } = props;
  return (
    <div>
      {props.place}
      {off_m !== null && (
        <div className="poi-card-off">{off_str(off_m, t)}</div>
      )}
    </div>
  );
}

export function PoiCard(props: {
  poi: MapPoi;
  route_title: string;
  on_mark: () => void;
  on_close: () => void;
}) {
  const { t } = useTranslation();
  const { poi } = props;
  const tags = poi.osm_tags;
  const about = [
    tags.name === undefined
      ? t("poi.unnamed") : t(`poi.kind.${poi.kind.id}`),
    poi_elev(poi),
  ];
  const facts = [
    { label: t("poi.open"), value: tags.opening_hours },
    { label: t("poi.capacity"), value: tags.capacity },
    { label: t("poi.phone"), value: tags.phone ?? tags["contact:phone"] },
  ].filter(({ value }) => value !== undefined);
  const links = [
    {
      label: t("poi.website"),
      url: web_url(tags.website ?? tags["contact:website"]),
    },
    {
      label: "OpenStreetMap",
      url: "https://www.openstreetmap.org/" +
        `${OSM_TYPES[poi.osm_type]}/${poi.osm_id}`,
    },
  ];

  return (
    <section className="poi-card" aria-label={t("poi.label")}>
      <CardHead
        icon={poi.kind.icon}
        title={poi_name(poi, t)}
        about={about.filter((part) => part !== null).join(", ")}
        on_close={props.on_close}
      />
      {poi.route_id !== null && (
        <CardPlace
          place={t("poi.along_route", {
            dist: dist_str(poi.dist_m), route: props.route_title,
          })}
          off_m={poi.off_m}
        />
      )}
      {facts.length > 0 && (
        <dl>
          {facts.map(({ label, value }) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      )}
      <div className="poi-card-links">
        {links.map(({ label, url }) => url !== null && (
          <a key={label} href={url} target="_blank" rel="noreferrer">
            {label}{icon("external", 12)}
          </a>
        ))}
      </div>
      <div className="poi-card-actions">
        <Button
          appearance="subtle"
          size="small"
          icon={icon("pin", 16)}
          onClick={props.on_mark}
        >
          {t("marker.add")}
        </Button>
      </div>
    </section>
  );
}
