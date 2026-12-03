import { stageLayoutFor } from "./stageLayout";

describe("stageLayoutFor", () => {
  it("keeps solo and pair layouts large and balanced", () => {
    expect(stageLayoutFor(1)).toEqual({ mode: "solo", columns: 1, rows: 1, visibleCount: 1, overflowCount: 0 });
    expect(stageLayoutFor(2)).toEqual({ mode: "pair", columns: 2, rows: 1, visibleCount: 2, overflowCount: 0 });
  });

  it("uses a two by two stage for three and four participants", () => {
    expect(stageLayoutFor(3)).toEqual({ mode: "quad", columns: 2, rows: 2, visibleCount: 3, overflowCount: 0 });
    expect(stageLayoutFor(4)).toEqual({ mode: "quad", columns: 2, rows: 2, visibleCount: 4, overflowCount: 0 });
  });

  it("uses predictable three and four column desktop grids with bounded overflow", () => {
    expect(stageLayoutFor(7)).toEqual({ mode: "adaptive", columns: 3, rows: 3, visibleCount: 7, overflowCount: 0 });
    expect(stageLayoutFor(10)).toEqual({ mode: "adaptive", columns: 4, rows: 3, visibleCount: 10, overflowCount: 0 });
    expect(stageLayoutFor(20)).toEqual({ mode: "adaptive", columns: 4, rows: 4, visibleCount: 15, overflowCount: 5 });
    expect(stageLayoutFor(20, true)).toEqual({ mode: "adaptive", columns: 2, rows: 4, visibleCount: 7, overflowCount: 13 });
    expect(stageLayoutFor(0)).toEqual({ mode: "solo", columns: 1, rows: 1, visibleCount: 0, overflowCount: 0 });
  });
});
