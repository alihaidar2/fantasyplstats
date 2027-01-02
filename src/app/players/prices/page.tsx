import type { Metadata } from "next";
import { formatNumber, formatPrice } from "@/components/features/players/player-format";
import {
  formatPriceChange,
  formatSignedInteger,
  signOf,
} from "@/components/features/players/players-table-format";
import {
  BandFigures,
  HubPage,
  HubTable,
  PlayerCell,
  Section,
  Signed,
  SubHeading,
  type Column,
  TeamName,
} from "@/components/features/players-hub/hub-ui";
import { PriceNews } from "@/components/features/players-hub/price-news";
import { FlagNow, PriceMoved, PriceNow, type Built } from "@/components/features/news/news-figures";
import { formatOwnership } from "@/components/features/players-hub/hub-format";
import { pricesAnswer } from "@/lib/answers";
import { getSnapshot } from "@/lib/data";
import { currentGameweek, formatFrom, seasonOfEvents } from "@/lib/fpl";
import { pageMetadata } from "@/lib/metadata";
import { loadRecentPriceDays } from "@/lib/price-record-pages";
import { projectionArchiveDir } from "@/lib/projection-pages";
import {
  buildPriceChanges,
  buildPriceLog,
  PLAYERS_HUB_PATHS,
  PRICE_LOG_DAYS,
  SEASON_LIST_LENGTH,
  type PriceLogNight,
  type PriceLogRow,
  type PriceRow,
} from "@/lib/stats/players-hub";
import { builtPrices } from "@/lib/stats/table-news";

const PATH = PLAYERS_HUB_PATHS.prices;

const tenths = (millions: number) => Math.round(millions * 10);

export const metadata: Metadata = pageMetadata({
  title: "FPL price changes today: risers and fallers",
  description:
    "Fantasy Premier League price rises and falls since the last deadline and across the season, with each player's transfers in and out this gameweek.",
  path: PATH,
});

/** The lists' columns. Flags and prices keep up with FPL's news since the build; transfers and ownership are the build's. */
function priceColumns(built: Built) {
  const player: Column<PriceRow> = { header: "Player", cell: (p) => <PlayerCell player={p} flag={<FlagNow id={p.id} built={built} flag={p.availability ?? undefined} />} /> };
  const team: Column<PriceRow> = { header: "Club", tone: "muted", bare: true, cell: (p) => <TeamName player={p} /> };
  const price: Column<PriceRow> = { header: "Price", numeric: true, cell: (p) => <PriceNow id={p.id} built={built} price={tenths(p.price)} /> };
  const changeEvent: Column<PriceRow> = {
    header: "Change",
    title: "Price change since the last deadline",
    numeric: true,
    cell: (p) => <PriceMoved id={p.id} built={built} price={tenths(p.price)} change={tenths(p.changeEvent)} />,
  };
  const changeStart: Column<PriceRow> = {
    header: "Season",
    title: "Price change since the start of the season",
    numeric: true,
    cell: (p) => <PriceMoved id={p.id} built={built} price={tenths(p.price)} change={tenths(p.changeStart)} />,
  };
  const owned: Column<PriceRow> = {
    header: "Owned by",
    title: "Percentage of FPL managers who own the player",
    numeric: true,
    cell: (p) => formatOwnership(p.ownership),
  };
  const net: Column<PriceRow> = {
    header: "Net",
    title: "Transfers in minus out since the last deadline",
    numeric: true,
    cell: (p) => <Signed sign={signOf(p.netTransfers)}>{formatSignedInteger(p.netTransfers)}</Signed>,
  };
  const transfers: Column<PriceRow>[] = [
    { header: "In", title: "Transfers in since the last deadline", numeric: true, cell: (p) => formatNumber(p.transfersIn) },
    { header: "Out", title: "Transfers out since the last deadline", numeric: true, cell: (p) => formatNumber(p.transfersOut) },
  ];

  /** The column a list is about: bolder, and beside the player on a phone. */
  const key = (column: Column<PriceRow>): Column<PriceRow> => ({ ...column, strong: true, phone: "key" });

  const THIS_WEEK: Column<PriceRow>[] = [player, team, price, key(changeEvent), changeStart, owned, ...transfers, net];
  const SEASON: Column<PriceRow>[] = [
    player,
    team,
    { header: "Start", title: "Price at the start of the season", numeric: true, cell: (p) => formatPrice(p.startPrice) },
    price,
    key(changeStart),
    owned,
  ];
  const TRANSFERS: Column<PriceRow>[] = [player, team, price, changeEvent, owned, ...transfers, key(net)];

  return { THIS_WEEK, SEASON, TRANSFERS };
}

const NIGHT: Column<PriceLogRow>[] = [
  { header: "Player", cell: (p) => <PlayerCell player={p} /> },
  { header: "Club", tone: "muted", bare: true, cell: (p) => <TeamName player={p} /> },
  { header: "Was", title: "Price before the change", numeric: true, cell: (p) => formatPrice(p.from) },
  { header: "Became", title: "Price after the change", numeric: true, cell: (p) => formatPrice(p.to) },
  {
    header: "Change",
    numeric: true,
    strong: true,
    phone: "key",
    cell: (p) => <Signed sign={signOf(p.change, 1)}>{formatPriceChange(p.change)}</Signed>,
  },
  { header: "Owned by", title: "Percentage of FPL managers who own the player now", numeric: true, phone: "hide", cell: (p) => formatOwnership(p.ownership) },
];

const nightFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const formatNight = (date: string) => nightFormat.format(new Date(`${date}T00:00:00Z`));

/** "Thursday 24 December", or the days it covers when some weren't recorded: "Thursday 10 to Friday 11 September". */
function nightTitle({ firstDate, date }: PriceLogNight): string {
  const last = formatNight(date);
  if (firstDate === date) return last;
  const first = formatNight(firstDate);
  return `${firstDate.slice(0, 7) === date.slice(0, 7) ? first.slice(0, first.lastIndexOf(" ")) : first} to ${last}`;
}

function List({
  label,
  rows,
  columns,
  empty,
}: Readonly<{ label: string; rows: PriceRow[]; columns: Column<PriceRow>[]; empty: string }>) {
  return rows.length ? (
    <HubTable label={label} columns={columns} rows={rows} />
  ) : (
    <p className="text-[15px] text-subtle">{empty}</p>
  );
}

export default function PricesPage() {
  const { bootstrap, generatedAt } = getSnapshot();
  const prices = buildPriceChanges(bootstrap);
  const season = seasonOfEvents(bootstrap.events);
  const built: Built = { season: season ?? "", at: generatedAt };
  const { THIS_WEEK, SEASON, TRANSFERS } = priceColumns(built);
  // Empty until the daily price record has two days to compare: the section is then left out.
  const nights = buildPriceLog(loadRecentPriceDays(projectionArchiveDir(), season), bootstrap);
  const gameweek = currentGameweek(bootstrap.events);
  const sinceShort = gameweek ? `Since GW${gameweek} deadline` : "Before the first deadline";
  const since = gameweek ? `since the Gameweek ${gameweek} deadline` : "before the first deadline";

  const answer = pricesAnswer(prices, since);

  return (
    <HubPage
      path={PATH}
      title="Price changes"
      intro={
        <>
          {answer && <p>{answer}</p>}
          <p>
            Below is every rise and fall {answer ? "in that time" : since}, the biggest moves of the season, and the transfers behind them. FPL
            changes prices once a day, overnight UK time, mostly in response to transfers.
          </p>
        </>
      }
      note={
        <>
          These are changes FPL has already made; this page doesn&apos;t predict the next ones. Transfers and ownership are from{" "}
          <time dateTime={generatedAt}>{formatFrom(generatedAt)}</time>.
        </>
      }
      aside={
        <BandFigures
          label="Price changes"
          figures={[
            { label: "▲ Risers", note: sinceShort, value: prices.risers.length, href: "#risers" },
            { label: "▼ Fallers", note: sinceShort, value: prices.fallers.length, href: "#fallers" },
          ]}
        />
      }
    >
      <PriceNews built={built} prices={builtPrices(bootstrap.elements)} />

      <Section
        id="this-gameweek"
        title="This gameweek"
        description={`Price changes ${since}, biggest first, with ties going to the more-owned player.`}
      >
        <div className="flex flex-col gap-5">
          <div className="min-w-0">
            <SubHeading id="risers">Risers ({prices.risers.length})</SubHeading>
            <List label="Price risers this gameweek" rows={prices.risers} columns={THIS_WEEK} empty={`No price rises ${since}.`} />
          </div>
          <div className="min-w-0">
            <SubHeading id="fallers">Fallers ({prices.fallers.length})</SubHeading>
            <List label="Price fallers this gameweek" rows={prices.fallers} columns={THIS_WEEK} empty={`No price falls ${since}.`} />
          </div>
        </div>
      </Section>

      {nights.length > 0 && (
        <Section
          id="by-night"
          title="Night by night"
          description={`The changes of each night in the ${PRICE_LOG_DAYS} days to ${formatNight(nights[0].date)}, newest first. FPL doesn't keep the dates, so this site records every price each morning.`}
        >
          {/* Even columns, so the nights' tables line up under each other. */}
          <div className="flex flex-col gap-5 lg:[&_table]:table-fixed">
            {nights.map((night) => (
              <div key={night.date} className="min-w-0">
                <SubHeading>{nightTitle(night)}</SubHeading>
                {night.rows.length ? (
                  <HubTable label={`Price changes, ${nightTitle(night)}`} columns={NIGHT} rows={night.rows} />
                ) : (
                  <p className="text-[15px] text-subtle">No price changes.</p>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section
        id="season"
        title="This season"
        description={`The ${SEASON_LIST_LENGTH} biggest rises and falls since the season's opening prices.`}
      >
        <div className="grid grid-cols-1 gap-x-8 gap-y-5 xl:grid-cols-2">
          <div className="min-w-0">
            <SubHeading>Biggest risers</SubHeading>
            <List label="Biggest price risers this season" rows={prices.seasonRisers} columns={SEASON} empty="No player has risen in price yet." />
          </div>
          <div className="min-w-0">
            <SubHeading>Biggest fallers</SubHeading>
            <List label="Biggest price fallers this season" rows={prices.seasonFallers} columns={SEASON} empty="No player has fallen in price yet." />
          </div>
        </div>
      </Section>

      <Section
        id="transfers"
        title="Transfers this gameweek"
        description={`The players with the most net transfers in and out ${since}. Heavy transfer traffic is what moves prices, but FPL doesn't publish its thresholds.`}
      >
        <div className="flex flex-col gap-5">
          <div className="min-w-0">
            <SubHeading>Most transferred in</SubHeading>
            <List label="Most net transfers in this gameweek" rows={prices.mostIn} columns={TRANSFERS} empty={`No transfers ${since} yet.`} />
          </div>
          <div className="min-w-0">
            <SubHeading>Most transferred out</SubHeading>
            <List label="Most net transfers out this gameweek" rows={prices.mostOut} columns={TRANSFERS} empty={`No transfers ${since} yet.`} />
          </div>
        </div>
      </Section>
    </HubPage>
  );
}
