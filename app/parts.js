export const kinds = [
  "depot",
  "pine",
  "tank",
  "shed",
  "freight",
  "crates",
  "signal",
  "custom",
];
export const palettes = [
  "#b45338",
  "#36726c",
  "#b88645",
  "#536c81",
  "#824743",
  "#60805b",
];
export function options() {
  const p = (k, x, y, s = 1, c = 0) => ({ k, x, y, s, c: palettes[c] });
  return [
    {
      name: "Valley Junction",
      parts: [
        p("depot", -16, 17),
        p("tank", 39, 21),
        p("pine", -50, 21, 1.16),
        p("pine", -42, 30, 0.8),
        p("pine", 53, 8, 0.72),
        p("crates", 19, 7),
        p("signal", -52, -25),
      ],
    },
    {
      name: "Pine Ridge",
      parts: [
        p("shed", 20, 18, 1.2, 1),
        p("pine", -44, 20, 1.4),
        p("pine", -30, 25),
        p("pine", -15, 18, 0.83),
        p("pine", 48, 17, 1.3),
        p("crates", -45, -27),
        p("signal", 45, -26),
      ],
    },
    {
      name: "Freight Yard",
      parts: [
        p("freight", -24, 17, 1, 3),
        p("shed", 25, 19, 1, 2),
        p("crates", 48, 7),
        p("crates", -15, 30),
        p("signal", -51, 9),
        p("tank", -49, 23, 0.76),
      ],
    },
  ];
}
export function shapes(k, c, custom) {
  let a = [];
  const wood = "#925634",
    cream = "#ffdfac",
    roof = "#35454a",
    dark = "#243338",
    iron = "#59676b",
    red = "#ac3925",
    gold = "#eba547";
  function b(x, y, z, w, d, h, color, r = 0) {
    a.push({ x, y, z, w, d, h, color, r });
  }
  function cy(x, y, z, d, h, color, t = d, r = 0) {
    a.push({ x, y, z, w: d, d, h, color, t, r });
  }
  const foot = (w, d) => b(0, 0, 1, w, d, 2, "#9b8673");
  if (k === "custom") return custom;
  if (k === "depot" || k === "shed") {
    let w = k === "depot" ? 42 : 23;
    foot(w + 6, 22);
    b(0, 0, 9, w, 16, 15, c);
    for (let i = -w / 2 + 1; i < w / 2; i += 2) b(i, -8, 9, 0.54, 0.64, 14, c);
    for (let side of [-1, 1]) {
      b(side * (w / 2 - 0.4), -8, 9, 1.3, 1.5, 15, cream);
      b(0, side * 5, 18, w + 5, 12, 2, roof, -side * 24);
      for (let i = -w / 2; i <= w / 2; i += 3)
        b(i, side * 5, 18.9, 0.55, 12, 0.6, roof, -side * 24);
    }
    b(0, 0, 17, w - 1, 9, 4, c);
    b(0, 0, 20.4, w + 5, 1.9, 1.6, iron);
    b(0, -8.45, 7, 6, 1.1, 11, cream);
    b(0, -9, 7, 4.5, 0.8, 10, wood);
    for (let i of [-1, 1]) {
      let x = w * 0.29 * i;
      b(x, -8.5, 10, 5.8, 1, 7, cream);
      b(x, -9, 10, 4.7, 0.6, 5.8, dark);
      b(x, -9.35, 10, 0.65, 0.5, 6, cream);
      b(x, -9.35, 10, 5, 0.5, 0.65, cream);
      b((i * w) / 2, 0, 10, 1, 6, 7, cream);
      b(i * (w / 2 + 0.5), 0, 10, 0.5, 5, 6, dark);
    }
    b(-w * 0.29, 3, 21, 3, 3, 9, c);
    b(-w * 0.29, 3, 25, 4, 4, 1, cream);
  } else if (k === "pine") {
    cy(0, 0, 5, 3, 10, wood);
    for (let i = 0; i < 4; i++)
      cy(
        0,
        0,
        11 + i * 5,
        16 - i * 2,
        14,
        ["#225545", "#29634a", "#367655", "#4d8961"][i],
        0.8,
      );
  } else if (k === "tank") {
    foot(18, 18);
    for (let x of [-6, 6]) for (let y of [-6, 6]) b(x, y, 11, 2, 2, 21, wood);
    for (let z of [7, 15, 21]) b(0, 0, z, 15, 15, 1.5, wood);
    cy(0, 0, 28, 18, 14, c);
    for (let z of [22, 27, 33]) cy(0, 0, z, 18.9, 1.25, roof);
    cy(0, 0, 38, 22, 7, roof, 1);
  } else if (k === "crates") {
    for (let [x, z] of [
      [-3.5, 3.5],
      [3.5, 3.5],
      [0, 10.4],
    ]) {
      b(x, 0, z, 7, 7, 7, "#cb8644");
      for (let s of [-2, 2]) b(x + s, 0, z, 0.9, 7.6, 7.2, wood);
    }
  } else if (k === "signal") {
    foot(7, 6);
    cy(0, 0, 11, 1.9, 21, iron);
    b(0, 0, 21, 5, 3, 10, dark);
    for (let i of [-1, 1])
      cy(0, -1.45, 21 + i * 2.2, 3, 1, i > 0 ? red : gold, 3, 90);
  } else if (k === "freight") {
    b(0, 0, 10, 32, 13, 12, c);
    b(0, 0, 16, 34, 14, 1.5, roof);
    b(0, -6.65, 10, 10, 1, 11, wood);
    for (let x of [-12, -8, 8, 12])
      for (let y of [-5, 5]) cy(x, y, 2.5, 5, 2.6, dark, 5, 90);
  } else if (k === "train") {
    b(0, 0, 6, 56, 13, 3, red);
    b(0, 0, 8, 54, 14, 1, dark);
    b(-17, 0, 14, 16, 13, 13, "#205b52");
    b(-17, 0, 21, 19, 16, 2, dark);
    for (let y of [-6.6, 6.6])
      for (let x of [-20, -14]) {
        b(x, y, 16, 5, 1, 6, gold);
        b(x, y * 1.06, 16, 4, 1, 5, dark);
      }
    for (let x of [-16, -5, 6, 19])
      for (let y of [-6.5, 6.5]) {
        let d = x === 19 ? 7 : 10;
        cy(x, y, d / 2, d, 2.4, dark, d, 90);
        cy(x, y * 1.18, d / 2, d * 0.77, 1, red, d * 0.77, 90);
        cy(x, y * 1.26, d / 2, 2, 1, gold, 2, 90);
      }
    b(-5, -8.6, 5, 24, 1, 1.3, iron);
    for (let x = -8; x <= 24; x += 1) cy(x, 0, 13, 11.5, 1.1, dark);
    for (let x of [-6, 7, 21]) cy(x, 0, 13, 12, 1, gold);
    cy(19, 0, 20, 4, 8, dark, 6);
    cy(19, 0, 24, 7, 1.8, iron);
    cy(2, 0, 19, 5, 4, gold);
    b(25, 0, 12, 3, 5, 5, iron);
    b(27, 0, 12, 1, 4, 4, cream);
  } else if (k === "track") {
    for (let i = -60; i <= 60; i += 5) b(i, -12, 0.6, 3, 21, 1.2, wood);
    for (let y of [-18.5, -5.5]) b(0, y, 1.6, 128, 1.5, 1.6, iron);
  }
  return a;
}
