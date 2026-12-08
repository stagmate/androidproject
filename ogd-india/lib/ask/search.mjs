// Keyword retrieval over the india-rag knowledge cards: BM25 (rank_bm25's BM25Okapi) plus an entity list,
// fused with weighted reciprocal-rank fusion. The Python version adds dense e5 embeddings; the website has no model.

const STOP = new Set(`a an and are as at be by can do does for from how i if in is it its of on or
should the their there these this to was what when where which who why will with you your
my me am have has had not`.split(/\s+/));
const TOK = /[a-z0-9]+(?:[-'][a-z0-9]+)*/g;

export const tokenize = (text) => (text.toLowerCase().match(TOK) || []).filter((t) => !STOP.has(t));

export class CardIndex {
  constructor(cards, { k1 = 1.5, b = 0.75, epsilon = 0.25, rrfK = 60, pool = 40, entityWeight = 1, bm25Weight = 1 } = {}) {
    this.cards = cards;
    this.pos = new Map(cards.map((c, i) => [c.id, i]));
    Object.assign(this, { k1, b, rrfK, pool, entityWeight, bm25Weight });
    this.docFreqs = [];
    this.docLen = [];
    const nd = new Map();
    let total = 0;
    for (const c of cards) {
      const toks = tokenize(c.text);
      this.docLen.push(toks.length);
      total += toks.length;
      const fr = new Map();
      for (const t of toks) fr.set(t, (fr.get(t) || 0) + 1);
      this.docFreqs.push(fr);
      for (const t of fr.keys()) nd.set(t, (nd.get(t) || 0) + 1);
    }
    this.avgdl = total / cards.length;
    this.idf = new Map();
    let idfSum = 0;
    const negative = [];
    for (const [w, freq] of nd) {
      const idf = Math.log(cards.length - freq + 0.5) - Math.log(freq + 0.5);
      this.idf.set(w, idf);
      idfSum += idf;
      if (idf < 0) negative.push(w);
    }
    const eps = epsilon * (idfSum / this.idf.size);
    for (const w of negative) this.idf.set(w, eps);
  }

  scores(query) {
    const sc = new Float64Array(this.cards.length);
    for (const q of tokenize(query)) {
      const idf = this.idf.get(q) || 0;
      if (!idf) continue;
      for (let i = 0; i < sc.length; i++) {
        const f = this.docFreqs[i].get(q) || 0;
        sc[i] += idf * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * this.docLen[i]) / this.avgdl)));
      }
    }
    return sc;
  }

  /** boostIds: cards of places/schemes named in the question, fused as a second ranked list. */
  search(query, { k = 5, kind = null, state = null, boostIds = [] } = {}) {
    const keep = (c) => (!kind || c.kind === kind) && (!state || c.state === state);
    const ranks = new Map();
    const sc = this.scores(query);
    const order = [...sc.keys()].sort((a, b) => sc[b] - sc[a]);
    let n = 0;
    for (const i of order) {
      if (sc[i] <= 0 || n >= Math.max(this.pool, k)) break;
      if (!keep(this.cards[i])) continue;
      n += 1;
      ranks.set(this.cards[i].id, { bm25: n });
    }
    n = 0;
    for (const id of boostIds) {
      const i = this.pos.get(id);
      if (i === undefined || !keep(this.cards[i])) continue;
      n += 1;
      ranks.set(id, { ...(ranks.get(id) || {}), entity: n });
    }
    const big = 1e6;
    const score = (r) => this.bm25Weight / (this.rrfK + (r.bm25 ?? big)) + this.entityWeight / (this.rrfK + (r.entity ?? big));
    return [...ranks].sort((a, b) => score(b[1]) - score(a[1])).slice(0, k)
      .map(([id, r]) => ({ ...this.cards[this.pos.get(id)], ranks: r }));
  }
}
