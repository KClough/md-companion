// Context for the map at the terminal, the notebook in conversation, and
// the stock list at the counter. The drawings are shared by both page hosts.
import type { PanelSize } from "../../../companion-kit/src/pagepanels.ts";
import type { FieldGuide } from "../fieldguide.ts";
import type { PanelViews } from "../panels.ts";
import type { Offer } from "../shopcompare.ts";
import type { Readout } from "../screen.ts";
import { action, deck, div, line, nav, node, photo, price, present, pages } from "./terminal.ts";
import { shopPick } from "./shopsdraw.ts";
import { contactLine } from "./notebookdraw.ts";

export const inMatrix = (guide?: FieldGuide) =>
  guide?.screen === "programs" || guide?.screen === "matrix" || guide?.screen === "cyberspace";

export function connection(guide: FieldGuide): HTMLElement {
  const who = guide.crew[guide.selected] ?? guide.crew[0];
  const box = div("sr-glass sr-details");
  const missing = !guide.deck
    ? "Collect the deck from Michael's lockbox at the motel."
    : !who.hasJack
      ? "This character needs a datajack. Try a street doc or a hired decker."
      : "";
  box.append(
    line(div("sr-title", "Cyberspace"), div("sr-price", guide.deck ? "Deck" : "No deck")),
    line(div("", who.name), div(!who.hasJack ? "sr-dangertext" : "sr-note", who.hasJack ? "Datajack" : "No datajack")),
  );
  if (missing) box.append(div("", missing));
  else box.append(div("sr-note", guide.codes.length ? guide.codes.join(" / ") : "No passcodes. Try a system search."));
  return box;
}
function programNumber(text = ""): string {
  return text.match(/\d+/)?.[0] ?? "—";
}

export function matrix(size: PanelSize, guide: FieldGuide, display?: Readout): HTMLElement {
  const body = deck(size);
  const values = display?.screen === guide.screen ? display.lines : [];
  const title = guide.screen === "matrix" ? "Matrix" : guide.screen === "programs" ? "Programs" : "Jack in";
  const character = guide.crew[guide.selected] ?? guide.crew[0];
  const head = line(div("sr-title", title), div("sr-price", character.name));
  head.className = "sr-banner";
  body.append(head);
  if (guide.screen === "cyberspace") {
    body.append(connection(guide));
    if (guide.deck && character.hasJack) body.append(div("sr-note", "Choose a system. Check your programs before you enter the host."));
    return body;
  }
  const card = div("sr-person"),
    pic = photo(character.face),
    details = div("sr-details");
  if (pic) card.append(pic);
  card.append(details);
  if (guide.screen === "programs") {
    const icon = display?.image && photo(display.image, 24, 8);
    const number = programNumber(values[0]);
    const label = line(div("sr-title", values[6] || "Selection"), div("sr-price", "Rating " + number));
    if (icon) {
      icon.style.width = "calc(var(--mm)*15)";
      label.prepend(icon);
    }
    details.append(label);
    const metric = (label: string, i: number, unit: string) =>
      details.append(line(div("", label), div("sr-note", programNumber(values[i]) + unit)));
    metric("Size", 1, " Mp");
    metric("Free memory", 2, " Mp");
    metric("Load time", 3, " s");
    const plan = div("sr-glass sr-details");
    plan.append(line(div("", "Success"), div("sr-price", values[4] || "—")), line(div("", "Defence"), div("sr-price", values[5] || "—")));
    body.append(card, plan, div("sr-note", "Set up your deck, then press Start to enter the host."));
  } else {
    const [nodeName, rating, ice, alert] = values;
    details.append(
      div("sr-title", nodeName?.replace(/\s+\?+$/, "") || "Connecting"),
      div("sr-price", !rating || /^\?+$/.test(rating) ? "Unidentified" : rating),
      div("", ice || "—"),
      div(alert && !/^No Alert$/i.test(alert) ? "sr-dangertext" : "sr-note", alert || "—"),
    );
    body.append(
      card,
      div(
        "sr-glass",
        nodeName?.startsWith("SAN")
          ? "System access node. Use Analyze to identify the security here."
          : "Check the alert before moving on. Use Analyze to identify the local defences.",
      ),
    );
    if (guide.codes.length) body.append(div("sr-note", guide.codes.join(" / ")));
  }
  return body;
}

type BookViews = Pick<PanelViews, "notebook"> & Partial<PanelViews>;
type BookState = { people: boolean; page: number; count: number };
const books = new WeakMap<HTMLElement, BookState>();
export function people(root: HTMLElement, size: PanelSize, v: BookViews): void {
  const { contacts, clues } = v.notebook;
  const talk = v.guide?.screen === "fixer";
  const state = books.get(root) ?? { people: contacts.length > 0 && !clues.length, page: 0, count: 0 };
  if (state.count !== clues.length) {
    state.count = clues.length;
    state.people = false;
    state.page = Math.max(0, clues.length - 1);
  }
  books.set(root, state);
  const draw = () => {
    const body = deck(size);
    if (talk) {
      const card = div("sr-person"),
        info = div("sr-details"),
        pic = v.display?.screen === "fixer" ? photo(v.display.image, 56, 72) : null;
      if (pic) card.append(pic);
      info.append(
        div("sr-title", v.map?.area === 13 ? "Jump House" : "Fixer"),
        div("sr-price", v.map?.area === 13 ? "Mr. Gunderson" : "Mr. Johnson"),
      );
      if (v.map?.area === 13) info.append(div("", "A   Ask for information"), div("", "B   Ask for work"), div("", "C   Leave"));
      card.append(info);
      body.append(card);
    }
    const tabs = div("sr-selector");
    for (const people of [false, true]) {
      const name = people ? "Contacts" : "Clues";
      const b = action(name + "  " + (people ? contacts.length : clues.length), "Show " + name, () => {
        state.people = people;
        draw();
      });
      b.setAttribute("aria-pressed", String(people === state.people));
      tabs.append(b);
    }
    body.append(tabs);
    if (state.people) {
      if (!contacts.length) body.append(div("sr-glass", "When someone gives you a number, their details appear here."));
      const entries: HTMLElement[] = [];
      for (const contact of contacts) {
        const card = div("sr-glass sr-details");
        card.append(line(div("sr-title", contact.name), div("sr-price", contact.role)), div("sr-tag", contactLine(contact)));
        for (const offer of contact.offers) card.append(div("", offer));
        entries.push(card);
      }
      body.append(pages(entries, 1, "contacts"));
    } else if (clues.length) {
      const i = Math.min(state.page, clues.length - 1);
      body.append(
        nav("Clue " + (i + 1) + " of " + clues.length, "Pocket Secretary", "clue", (by) => {
          state.page = (i + by + clues.length) % clues.length;
          draw();
        }),
      );
      const box = div("sr-glass sr-details");
      for (const paragraph of clues[i]) box.append(div("sr-note", paragraph));
      body.append(box);
    } else body.append(div("sr-glass", v.goals?.current?.body || "New clues from your Pocket Secretary appear here."));
    present(root, body);
  };
  draw();
}

type ShopViews = Pick<PanelViews, "shops"> & Partial<PanelViews>;
/** `all`: the whole list is open over the item at the counter; moving the game's cursor closes it. */
type Choice = { shop: number; section: number; cursor: string; all: boolean };
const chosenStock = new WeakMap<HTMLElement, Choice>();

/** What is left of the nuyen after a purchase, or how much is missing. */
function wallet(held: number, asked: number): HTMLElement {
  return div(held < asked ? "sr-dangertext" : "sr-note", held < asked ? price(asked - held) + " short" : price(held - asked) + " left");
}

/** The item at the counter: the price asked, a table of now and after, and one plain answer (first in a narrow column, which scrolls). */
function comparison(offer: Offer, picture: HTMLElement | null, narrow: boolean): HTMLElement[] {
  const card = div("sr-person"),
    info = div("sr-details"),
    asked = div("sr-asked"),
    figures = div("sr-line");
  if (picture) card.append(picture);
  if (offer.price !== null) asked.append(div("sr-price", price(offer.price)));
  if (offer.buyer) asked.append(div("", "for " + offer.buyer));
  figures.append(asked, offer.price === null ? div("sr-note", price(offer.held) + " held") : wallet(offer.held, offer.price));
  info.append(div("sr-title", offer.name), figures);
  card.append(info);
  const table = div("sr-offer");
  table.setAttribute("role", "table");
  const add = (cells: HTMLElement[], heads = false) => {
    const line = div("sr-offerrow" + (heads ? " heads" : ""));
    line.setAttribute("role", "row");
    for (const cell of cells) cell.setAttribute("role", heads ? "columnheader" : "cell");
    line.append(...cells);
    table.append(line);
  };
  if (offer.rows.length) add([div("sr-tag"), div("sr-tag", offer.heads[0]), div("sr-tag", offer.heads[1]), div("sr-tag")], true);
  for (const r of offer.rows) {
    const tone = r.word === "same" ? "same" : r.tone;
    const word = div("sr-tag sr-word " + tone, r.word);
    if (r.tone !== "plain") {
      const way = node("i", "sr-way" + (r.tone === "bad" ? " down" : ""));
      way.setAttribute("aria-hidden", "true");
      word.append(way);
    }
    add([div("", r.label), div(tone === "same" ? "same" : "", r.now), div(tone, r.after), word]);
  }
  const answer = div("sr-glass sr-answer " + offer.tone);
  answer.append(div("sr-title", offer.answer), div("", offer.why));
  if (!offer.rows.length) return [card, answer];
  return narrow ? [card, answer, table] : [card, table, answer];
}

export function stock(root: HTMLElement, size: PanelSize, v: ShopViews): void {
  const shops = v.shops.shops;
  const counter = v.guide?.counter;
  const offer = v.guide?.offer ?? null;
  const choice = chosenStock.get(root) ?? { shop: -1, section: 0, cursor: "", all: false };
  const cursor = JSON.stringify([counter, offer?.name, offer?.buyer]);
  if (choice.cursor !== cursor) {
    choice.cursor = cursor;
    choice.all = false;
    if (counter) {
      choice.shop = counter.shop;
      choice.section = Math.max(0, counter.section);
    }
  }
  chosenStock.set(root, choice);
  const narrow = size.width < 100 * size.mm;
  // Changes between the item and the whole list. The two buttons share one place, so the pad's focus stays on it.
  const turn = (text: string, all: boolean) => {
    const b = action(text, text, () => {
      if (!all && counter) {
        choice.shop = counter.shop;
        choice.section = Math.max(0, counter.section);
      }
      choice.all = all;
      draw();
      root.querySelector<HTMLElement>(".sr-turn")?.focus({ preventScroll: true });
    });
    b.className = "sr-turn";
    return b;
  };
  const draw = () => {
    const body = deck(size);
    const at = Math.max(
      0,
      shops.findIndex((s) => s.n === shopPick(v.shops, choice.shop)),
    );
    const shop = shops[at];
    const here = v.shops.districts[shop.district] || "";
    const item = !choice.all && counter ? offer : null;
    // A long table, or a narrow column, takes the room of the shop's name and arrows: the button below leads to every shop.
    if (!item || (item.rows.length < 5 && !narrow))
      body.append(
        nav(shop.name, here + "  " + (at + 1) + "/" + shops.length, "shop", (by) => {
          choice.shop = shops[(at + by + shops.length) % shops.length].n;
          choice.section = 0;
          choice.all = true;
          draw();
        }),
      );
    if (item && counter) {
      const drawn =
        counter.section >= 0 && v.display?.item === [counter.shop, counter.section, counter.row].join("/") ? v.display.image : "";
      body.append(...comparison(item, drawn ? photo(drawn, 64, 32) : null, narrow), turn("All stock and prices", true));
      present(root, body);
      return;
    }
    const sections = shop.sections;
    const selected = sections[choice.section] ? choice.section : 0;
    if (sections.length > 1) {
      const tabs = div("sr-selector");
      sections.forEach((s, i) => {
        const name = s.title.split(" (")[0].replace("Cyberdecks", "Decks");
        const button = action(name, "Browse " + name, () => {
          choice.section = i;
          draw();
        });
        button.setAttribute("aria-pressed", String(i === selected));
        tabs.append(button);
      });
      body.append(tabs);
    }
    const section = sections[selected];
    const held = v.party?.[0]?.nuyen;
    if (held !== undefined)
      body.append(
        line(
          div("sr-price", price(held) + " held"),
          div("", v.shops.off ? "Negotiation  −" + Math.round(v.shops.off * 100) + "%" : "List prices"),
        ),
      );
    if (section?.title.startsWith("Programs")) body.append(div("sr-tag", "Program prices depend on level."));
    const rows: HTMLElement[] = [];
    let picked = 0;
    for (const item of section?.items ?? []) {
      const row = line(div("", item.name), div("sr-price", item.price ? price(item.price) : ""));
      row.classList.add("sr-stockline");
      if (offer?.item === item.name && counter?.shop === shop.n) {
        row.classList.add("picked");
        picked = rows.length;
      }
      if (item.note) row.append(div("sr-tag", item.note));
      rows.push(row);
    }
    // The rows that fit above the buttons, in layout units: the shop, its tabs, the money, the pages.
    const notes = !!section?.items.some((i) => i.note);
    const taken =
      29.5 +
      (sections.length > 1 ? (sections.length > 3 ? 27 : 14) : 0) +
      (offer ? 14 : 0) +
      (section?.title.startsWith("Programs") ? 6 : 0);
    const room = Math.floor((size.height / size.mm - taken) / (notes ? 12 : 7.6));
    const most = narrow ? 3 : size.height >= size.mm * 120 ? 7 : notes ? 4 : 5;
    body.append(pages(rows, Math.max(2, Math.min(most, room)), "Stock", "div", "sr-stocks", picked));
    if (offer) body.append(turn("Back to " + offer.name, false));
    present(root, body);
  };
  draw();
}
