// Load the engine from disk (tests and scripts; the API route imports the JSON instead).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createEngine } from "./engine.mjs";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const json = (p) => JSON.parse(readFileSync(here(p), "utf8"));

export function loadEngine() {
  const d = "../../public/data/";
  const raw = {
    config: json(d + "config.json"), indicators: json(d + "nfhs_indicators.json"), states: json(d + "nfhs_states.json"),
    districts: json(d + "nfhs_districts.json"), aqi: json(d + "aqi_cities.json"), diwali: json(d + "aqi_diwali.json"),
    lexicon: json("./lexicon.json"),
  };
  return createEngine(raw, json("./cards.json"));
}
