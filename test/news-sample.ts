// FPL's answer for the news tests, made from the recorded bootstrap: the same
// game with some players' flags and prices changed.

import { newsBootstrapSchema, type NewsBootstrap, type NewsElement } from "../src/lib/fpl/news";
import { loadBootstrap } from "./helpers";

export type NewsEdit = Partial<Omit<NewsElement, "id">>;

/** The recorded game with `edits` by player id. */
export function sampleNews(edits: Readonly<Record<number, NewsEdit>> = {}, source: unknown = loadBootstrap()): NewsBootstrap {
  const bootstrap = newsBootstrapSchema.parse(source);
  return { ...bootstrap, elements: bootstrap.elements.map((e) => ({ ...e, ...edits[e.id] })) };
}

/** Every player available. */
export const fit: NewsEdit = { status: "a", chance_of_playing_next_round: null, news: "", news_added: null };
export const knock: NewsEdit = {
  status: "d",
  chance_of_playing_next_round: 50,
  news: "Knock - 50% chance of playing",
  news_added: "2026-09-11T10:30:06.365141Z",
};
