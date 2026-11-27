// Unidades de duração em segundos
export const UNIT = { round: 6, min: 60, hour: 3600, day: 86400 };

// Valores conferidos na tabela "Light Sources and Illumination" do PF1e:
//   bright = raio de luz normal; dim = raio TOTAL (luz normal + faixa de luz fraca).
//   No Foundry, "dim" é o raio total, por isso Tocha = 20 / 40.
//
// place: "token"  -> alvo marcado, senão o conjurador
//        "choice" -> alvo marcado; sem alvo, pergunta (token do conjurador ou ponto no mapa)
//        "point"  -> sempre posiciona clicando no mapa (count = quantas luzes)
// perLevel: duração por nível de conjurador; fixed: duração fixa; nenhum dos dois = permanente.
export const SPELLS = [
  { key: "light", names: ["light", "luz"], place: "choice", perLevel: 10, unit: "min",
    light: { bright: 20, dim: 40, color: "#fffbe8", alpha: 0.25, anim: "pulse", speed: 3, intensity: 5 } },

  { key: "dancing-lights", names: ["dancing lights", "luzes dançantes", "luzes dancantes"], place: "point", count: 4, cluster: 10, range: "medium",
    fixed: 1, unit: "min",
    light: { bright: 20, dim: 40, color: "#ffb46b", alpha: 0.4, anim: "torch", speed: 4, intensity: 4 } },

  { key: "daylight", names: ["daylight", "luz do dia"], place: "choice", perLevel: 10, unit: "min",
    light: { bright: 60, dim: 120, color: "#fff4cc", alpha: 0.3, anim: "sunburst", speed: 2, intensity: 4 } },

  { key: "continual-flame", names: ["continual flame", "chama contínua", "chama continua"], place: "choice",
    light: { bright: 20, dim: 40, color: "#ff9a3c", alpha: 0.35, anim: "torch", speed: 4, intensity: 4 } },

  { key: "produce-flame", names: ["produce flame", "produzir chama"], place: "token", perLevel: 1, unit: "min",
    light: { bright: 20, dim: 40, color: "#ff8a2a", alpha: 0.4, anim: "flame", speed: 5, intensity: 6 } },

  // Escuridão: reduz o nível de luz em 1 passo (20 ft); Escuridão Profunda reduz 2 passos (60 ft)
  { key: "darkness", names: ["darkness", "escuridão", "escuridao"], place: "choice", perLevel: 1, unit: "min",
    light: { bright: 20, dim: 20, color: "#000000", alpha: 0.5, luminosity: 0.6, negative: true, anim: "magicalGloom", speed: 2, intensity: 4 } },
  { key: "deeper-darkness", names: ["deeper darkness", "escuridão profunda", "escuridao profunda"], place: "choice", perLevel: 10, unit: "min",
    light: { bright: 60, dim: 60, color: "#000000", alpha: 0.6, luminosity: 1, negative: true, anim: "roiling", speed: 3, intensity: 5 } },

  // Visão
  { key: "darkvision", names: ["darkvision", "visão no escuro", "visao no escuro"], place: "token", perLevel: 1, unit: "hour",
    sight: { mode: "darkvision", range: 60 } },
  { key: "darkvision-greater", names: ["darkvision, greater", "greater darkvision", "visão no escuro maior", "visao no escuro maior"], place: "token", perLevel: 1, unit: "hour",
    sight: { mode: "darkvision", range: 120 } },
  { key: "see-invisibility", names: ["see invisibility", "ver o invisível", "ver o invisivel"], place: "token", perLevel: 10, unit: "min",
    detect: [{ id: "seeInvisibility", range: null }] },
  { key: "true-seeing", names: ["true seeing", "visão da verdade", "visao da verdade"], place: "token", perLevel: 1, unit: "min",
    detect: [{ id: "seeAll", range: 120 }] }
];

// ----- ITENS DE LUZ (predefinições) -----
export const PRESETS = {
  candle:   { label: "Vela",             names: ["candle", "vela"],
              bright: 0,  dim: 5,  color: "#ff9a3c", alpha: 0.25, anim: "torch", speed: 3, intensity: 2 },
  torch:    { label: "Tocha",            names: ["torch", "tocha"],
              bright: 20, dim: 40, color: "#ff8a2a", alpha: 0.4,  anim: "torch", speed: 5, intensity: 5 },
  lamp:     { label: "Lamparina",        names: ["lamp, common", "lamp", "lamparina"],
              bright: 15, dim: 30, color: "#ffb04a", alpha: 0.3,  anim: "torch", speed: 3, intensity: 3 },
  hooded:   { label: "Lanterna (coberta)", names: ["lantern, hooded", "lantern", "lanterna", "lanterna coberta"],
              bright: 30, dim: 60, color: "#ffb04a", alpha: 0.3,  anim: "torch", speed: 2, intensity: 2 },
  bullseye: { label: "Lanterna (foco)",  names: ["lantern, bullseye", "lanterna de foco"],
              bright: 60, dim: 120, angle: 60, color: "#ffc866", alpha: 0.3, anim: "torch", speed: 2, intensity: 2 },
  sunrod:   { label: "Bastão do Sol",    names: ["sunrod", "bastão do sol", "bastao do sol"],
              bright: 30, dim: 60, color: "#fff2c2", alpha: 0.3,  anim: "pulse", speed: 1, intensity: 1 },
  everburn: { label: "Tocha Perpétua",   names: ["everburning torch", "tocha perpétua", "tocha perpetua"],
              bright: 20, dim: 40, color: "#ff9a3c", alpha: 0.35, anim: "torch", speed: 3, intensity: 3 }
};
