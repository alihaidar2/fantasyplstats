import type { Metadata } from "next";
import { POS_CLASS } from "@/components/common/pos";
import { PROSE_LINK_CLASS } from "@/components/common/styles";
import { OpinionPlayerName, ViewChip } from "@/components/features/opinions/opinion-ui";
import css from "@/components/features/opinions/opinions.module.css";
import { OpinionsTable } from "@/components/features/opinions/opinions-table";
import { EmptyState, HubPage, Section } from "@/components/features/players-hub/hub-ui";
import { getOpinions } from "@/lib/data";
import { formatUpdatedAt } from "@/lib/fpl";
import { opinionsMetadata } from "@/lib/metadata";
import type { DisagreementCard, OpinionFigurehead, OpinionsPage } from "@/lib/opinion-pages";
import { PATHS } from "@/lib/site";

export function generateMetadata(): Metadata {
  return opinionsMetadata(getOpinions()?.gameweek ?? null);
}

const RULES_URL = "https://github.com/alihaidar2/fantasyplstats/blob/master/docs/second-opinions.md";
const POSITIONS = ["", "GKP", "DEF", "MID", "FWD"];

const COUNTS = ["", "", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];

/** How many of the disagreements the band names. */
const BAND_APART = 3;

const Player = ({ player, note }: Readonly<{ player: OpinionFigurehead; note?: string }>) => (
  <OpinionPlayerName {...player} note={note ?? `${player.club} ${POSITIONS[player.position]}`} />
);

/** The band's main thing: who every source has high, and who they are furthest apart on. */
function BandCard({ page }: Readonly<{ page: OpinionsPage }>) {
  return (
    <div className={`panel ${css.root} ${css.main}`}>
      <section aria-labelledby="agreed">
        <h2 id="agreed" className="kicker">
          High with every source
        </h2>
        {page.agreed.length ? (
          <ul>
            {page.agreed.map((p) => (
              <li key={p.id} className={POS_CLASS[p.position]}>
                <Player player={p} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-[15px] text-fg2">Nobody this gameweek.</p>
        )}
      </section>
      {page.apart.length > 0 && (
        <section aria-labelledby="furthest">
          <h2 id="furthest" className="kicker">
            Furthest apart
          </h2>
          <ul className={css.wide}>
            {page.apart.slice(0, BAND_APART).map((p) => (
              <li key={p.id} className={POS_CLASS[p.position]}>
                <Player player={p} note={p.title} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Card({ card }: Readonly<{ card: DisagreementCard }>) {
  return (
    <li className={`${css.card} ${POS_CLASS[card.position]}`}>
      <Player player={card} />
      <h3>{card.title}</h3>
      <dl>
        {card.facts.map((f) => (
          <div key={f.source}>
            <dt>
              {f.source}
              <br />
              <ViewChip view={f.view} />
            </dt>
            <dd>{f.text}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

// Every source the site has on the next gameweek, side by side and never
// combined: src/lib/opinion-pages.ts builds the sources, and the rules for a
// reading, agreement and disagreement are in src/lib/stats/opinions.ts. With
// fewer than two sources it is a short explanation, noindex and out of the menu.
export default function OpinionsPageRoute() {
  const page = getOpinions();
  if (!page) {
    return (
      <HubPage
        path={PATHS.opinions}
        title="Second opinions"
        intro="This site's expected points, elite managers, creators and the crowd, side by side for the next gameweek."
      >
        <EmptyState title="No second opinions yet.">
          <p>This page compares sources, and there are fewer than two for the next gameweek. It fills in once a gameweek is next and players are owned.</p>
        </EmptyState>
      </HubPage>
    );
  }

  return (
    <HubPage
      path={PATHS.opinions}
      title={`Second opinions: Gameweek ${page.gameweek}`}
      intro={
        <p>
          {COUNTS[page.sources.length] ?? page.sources.length} views of the same players, side by side and never blended into one score. Where they disagree is
          where your own judgement matters most.
        </p>
      }
      note={
        <>
          As of <time dateTime={page.updated}>{formatUpdatedAt(page.updated)}</time>. The sources aren&apos;t independent: they all see the same FPL data, the model counts ownership and transfers,
          and some creators are among the elite managers.
        </>
      }
      aside={<BandCard page={page} />}
    >
      {page.apart.length > 0 && (
        <Section
          id="disagree"
          title="Where they disagree"
          description="For each source, the player it has high that the most others have low, then the player it has low that the most others have high. Players FPL has ruled out are left to the table."
        >
          <ul className={`${css.root} ${css.cards}`}>
            {page.apart.map((card) => (
              <Card key={card.id} card={card} />
            ))}
          </ul>
        </Section>
      )}

      <Section
        id="players"
        title="Every source, player by player"
        note={`Sources disagree on ${page.split} of ${page.rows.length}`}
        description="Players at least one source has high, or owned by 5% or more of all managers."
      >
        <div className={css.root}>
          <div className={css.key}>
            <span>
              <ViewChip view={1} />
            </span>
            <span>
              <ViewChip view={0} />
            </span>
            <span>
              <ViewChip view={-1} />
            </span>
            <a href="#sources" className={PROSE_LINK_CLASS}>
              What each level means
            </a>
          </div>
          <OpinionsTable rows={page.rows} columns={page.sources.map(({ id, heading, title }) => ({ id, heading, title }))} gameweek={page.gameweek} />
        </div>
      </Section>

      <Section
        id="sources"
        title="What each source is, and how far to trust it"
        description="A manager can own only 15 players, so a low share often means no room rather than no faith."
      >
        <div className={css.about}>
          {page.sources.map((s) => (
            <section key={s.id} aria-labelledby={`source-${s.id}`}>
              <h3 id={`source-${s.id}`}>{s.heading}</h3>
              <p>{s.about}</p>
              <p>{s.rule}</p>
              <p>
                <b>How fresh:</b> {s.fresh}
              </p>
              <p>
                <b>Tested:</b> {s.tested}{" "}
                {s.links.map((l, i) => (
                  <span key={l.href}>
                    {i > 0 && " · "}
                    <a href={l.href} className={PROSE_LINK_CLASS}>
                      {l.label}
                    </a>
                  </span>
                ))}
              </p>
            </section>
          ))}
        </div>
        <p className="mt-5 max-w-prose text-[15px] leading-normal text-fg2">
          Agreement isn&apos;t evidence. This site hasn&apos;t tested whether players the sources agree on go on to score more, so it
          doesn&apos;t say they do.{" "}
          <a href={RULES_URL} className={PROSE_LINK_CLASS}>
            The rules in full
          </a>
          .
        </p>
      </Section>
    </HubPage>
  );
}
