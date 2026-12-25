import { describe, expect, it } from "vitest";
import { list_pois, type Poi } from "../../src/ui/poi";
import type { RouteTracks } from "../../src/ui/route-map";

function poi(osm_id: number, osm_tags: Poi["osm_tags"], dist_m = 7000): Poi {
  return {
    osm_type: "n", osm_id, lat: 53, long: 18, osm_tags, dist_m, off_m: 70,
  };
}

function tracks(...routes: Poi[][]): RouteTracks {
  return Object.fromEntries(routes.map((pois, index) => [
    `route-${index + 1}`,
    { color: "#111111", points: [], hidden: false, pois },
  ]));
}

describe("points of interest on the map", () => {
  function kind_of(osm_tags: Poi["osm_tags"]): string | undefined {
    return list_pois(tracks([poi(1, osm_tags)]), null)[0]?.kind.id;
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
    expect(list_pois(shared, null)).toMatchObject([{ dist_m: 9000 }]);
    expect(list_pois(shared, "route-2"))
      .toMatchObject([{ dist_m: 100, route_id: "route-2" }]);
  });

  it("keeps a point of a hidden route while another one has it", () => {
    const shared = tracks([poi(1, {}), poi(2, {})], [poi(1, {})]);
    shared["route-1"]!.hidden = true;
    expect(list_pois(shared, "route-1"))
      .toMatchObject([{ osm_id: 1, route_id: "route-2" }]);
  });
});
