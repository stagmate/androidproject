// The engine with its data bundled in (used by the /api/ask route; the JSON ships inside the server function).
import config from "../../public/data/config.json";
import indicators from "../../public/data/nfhs_indicators.json";
import states from "../../public/data/nfhs_states.json";
import districts from "../../public/data/nfhs_districts.json";
import aqi from "../../public/data/aqi_cities.json";
import diwali from "../../public/data/aqi_diwali.json";
import lexicon from "./lexicon.json";
import cards from "./cards.json";
import { createEngine } from "./engine.mjs";

let engine = null;
export function getEngine() {
  if (!engine) engine = createEngine({ config, indicators, states, districts, aqi, diwali, lexicon }, cards);
  return engine;
}
/** Cards cited as [kind:id] in an answer, so the page can show what each citation says. */
export function citedCards(answer) {
  const ids = [...new Set([...answer.matchAll(/\[((?:method|indicator|sdg|scheme|state|district|city):[^\]]+)\]/g)].map((m) => m[1]))];
  const byId = new Map(cards.map((c) => [c.id, c]));
  return ids.filter((id) => byId.has(id)).map((id) => ({ id, title: byId.get(id).title, text: byId.get(id).text }));
}
