import { afterEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import {
  POI_GROUPS, list_pois, type Poi, type RoutePoi,
} from "../../src/ui/poi";
import { PoiCard } from "../../src/ui/poi-card";
import type { RouteTracks } from "../../src/ui/route-map";
import { render_ui, reset_locale, set_locale, t } from "./test-utils";

const ALL = POI_GROUPS.map(({ id }) => id);

function poi(
  osm_id: number, osm_tags: Poi["osm_tags"], dist_m = 7000,
): RoutePoi {
  return {
    osm_type: "n", osm_id, lat: 53, long: 18, osm_tags, dist_m, off_m: 70,
  };
}

function tracks(...routes: RoutePoi[][]): RouteTracks {
  return Object.fromEntries(routes.map((pois, index) => [
    `route-${index + 1}`,
    {
      color: "#111111", auto_color: "#111111", points: [], hidden: false,
      picked: true, pois,
    },
  ]));
}

describe("points of interest on the map", () => {
  function kind_of(osm_tags: Poi["osm_tags"]): string | undefined {
    return list_pois(tracks([poi(1, osm_tags)]), null, ALL, [])[0]?.kind.id;
  }

  it("takes the kind from the tags", () => {
    expect(kind_of({ tourism: "wilderness_hut" })).toBe("hut");
    expect(kind_of({ natural: "saddle" })).toBe("pass");
    expect(kind_of({ historic: "tomb" })).toBe("historic");
    expect(kind_of({ amenity: "parking" })).toBe("parking");
    expect(kind_of({ amenity: "library" })).toBe("other");
  });

  it("prefers the more useful kind of a place with several tags", () => {
    expect(kind_of({ amenity: "toilets", tourism: "picnic_site" }))
      .toBe("picnic");
    expect(kind_of({ amenity: "drinking_water", tourism: "alpine_hut" }))
      .toBe("hut");
    expect(kind_of({ tourism: "attraction", historic: "castle" }))
      .toBe("historic");
  });

  it("leaves out lakes and ponds", () => {
    expect(kind_of({ natural: "water", name: "Long Lake" })).toBeUndefined();
  });

  it("shows a point near two routes once, on the selected one", () => {
    const shared = tracks(
      [poi(1, { natural: "peak" }, 9000)], [poi(1, { natural: "peak" }, 100)],
    );
    expect(list_pois(shared, null, ALL, [])).toMatchObject([{ dist_m: 9000 }]);
    expect(list_pois(shared, "route-2", ALL, []))
      .toMatchObject([{ dist_m: 100, route_id: "route-2" }]);
  });

  it("shows the points of a route not picked only while it is selected", () => {
    const both = tracks([poi(1, {})], [poi(2, {})]);
    both["route-2"]!.picked = false;
    expect(list_pois(both, null, ALL, [])).toMatchObject([{ osm_id: 1 }]);
    expect(list_pois(both, "route-2", ALL, [])).toHaveLength(2);
  });

  it("keeps a point of a hidden route while another one has it", () => {
    const shared = tracks([poi(1, {}), poi(2, {})], [poi(1, {})]);
    shared["route-1"]!.hidden = true;
    expect(list_pois(shared, "route-1", ALL, []))
      .toMatchObject([{ osm_id: 1, route_id: "route-2" }]);
  });

  it("adds the points of the area that are not near a visible route", () => {
    const area: Poi[] = [poi(1, {}), poi(2, {}), poi(3, { natural: "water" })];
    const near = tracks([poi(1, {})]);
    expect(list_pois(near, null, ALL, area)).toMatchObject([
      { osm_id: 1, route_id: "route-1" }, { osm_id: 2, route_id: null },
    ]);
    near["route-1"]!.hidden = true;
    expect(list_pois(near, "route-1", ALL, area)).toMatchObject([
      { osm_id: 1, route_id: null }, { osm_id: 2, route_id: null },
    ]);
    expect(list_pois(near, null, [], area)).toEqual([]);
  });
});

describe("groups of points of interest", () => {
  it("shows only the picked groups", () => {
    const city = tracks([
      poi(1, { amenity: "parking" }), poi(2, { amenity: "drinking_water" }),
      poi(3, { historic: "ruins" }),
    ]);
    expect(list_pois(city, null, ["water"], []))
      .toMatchObject([{ osm_id: 2 }]);
  });
});

describe("details of a point of interest", () => {
  afterEach(reset_locale);

  function show(osm_tags: Poi["osm_tags"], near_route = true) {
    const all = [poi(42, osm_tags)];
    const [item] = near_route
      ? list_pois(tracks(all), null, ALL, []) : list_pois({}, null, ALL, all);
    return render_ui(
      <PoiCard
        poi={item!}
        route_title="To the lake"
        on_mark={() => {}}
        on_close={() => {}}
      />
    );
  }

  it("shows what OpenStreetMap has", () => {
    show({
      tourism: "alpine_hut", name: "Heron Hut", ele: "1643",
      opening_hours: "Jun 15-Sep 20", capacity: "48",
      "contact:phone": "+00 000", website: "heron.example/hut",
    });
    const card = screen.getByLabelText(t("poi.label"));
    expect(card).toHaveTextContent("Heron HutMountain hut, 1,643 m");
    expect(card).toHaveTextContent(
      "7.00 km into To the lake70 m off the route"
    );
    expect(card).toHaveTextContent("Jun 15-Sep 20");
    expect(card).toHaveTextContent("48");
    expect(card).toHaveTextContent("+00 000");
    expect(screen.getByRole("link", { name: t("poi.website") }))
      .toHaveAttribute("href", "https://heron.example/hut");
    expect(screen.getByRole("link", { name: "OpenStreetMap" }))
      .toHaveAttribute("href", "https://www.openstreetmap.org/node/42");
  });

  it("tells no distance for a point that is not near a route", () => {
    show({ natural: "peak", name: "High Rock" }, false);
    expect(screen.getByLabelText(t("poi.label")))
      .toHaveTextContent(/^High RockPeakOpenStreetMap/);
  });

  it("leaves out what is not known", () => {
    show({ natural: "spring" });
    const card = screen.getByLabelText(t("poi.label"));
    expect(card).toHaveTextContent(
      `${t("poi.kind.spring")}${t("poi.unnamed")}7.00 km`
    );
    expect(card.querySelector("dl")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("does not link to anything but web pages", () => {
    show({ natural: "spring", website: "javascript:alert(1)" });
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("follows the language and the units", async () => {
    show({ natural: "peak", ele: "1000" });
    await set_locale("ru", "imperial");
    expect(screen.getByLabelText(t("poi.label")))
      .toHaveTextContent("Вершина");
  });
});
