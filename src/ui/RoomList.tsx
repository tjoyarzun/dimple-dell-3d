import { useMemo, useState } from "react";
import type { HouseModel } from "../model/schema";
import { roomSummaries, matchRooms, areaCoverage, type RoomSummary } from "../rooms/summary";
import { formatFeetInches } from "../model/format";

/**
 * The building's programme, with the numbers it actually knows.
 *
 * Two jobs, which is why it is plain semantic HTML. It is the panel a viewer
 * opens to ask how big a room is — the first question anyone asks about a house
 * and one the app answered nowhere until now, though the README claimed it did.
 * And it is the whole experience when WebGL is unavailable, where it stands
 * alone as the accessible equivalent of the walkthrough. It is a mitigation for
 * that, not an equivalent, and the README says so.
 *
 * ## Why an area can be missing, and why that is said out loud
 *
 * Areas are traced by flooding the wall raster from each room's label anchor.
 * Fifteen of the forty rooms have no traced area: twelve fills escape through a
 * gap in the walls wider than 2 ft, and three rooms carry no label on the
 * drawing at all. Those rows say "not traced" rather than showing a plausible
 * number, because the one output this app must never produce is a confident
 * wrong answer about the house.
 *
 * ## Why a shared area is labelled shared
 *
 * Several rooms can fill to one region. Sometimes that is the building — Entry,
 * Living Room and Kitchen are one open-plan space — and sometimes it is a
 * defect, as where BATH 208 shares 460 SF with the 2-car garage because a wall
 * between them was never detected. The list cannot tell those apart, so it
 * never presents a shared figure as one room's size. Which also means the
 * defects look like defects.
 */
export function RoomList({
  model,
  /**
   * Show the list's own heading.
   *
   * Off inside the room panel, whose card header already says Rooms — but ON by
   * default, because this list is also the WebGL-unavailable fallback, where it
   * stands alone and needs a heading of its own.
   */
  heading = true,
}: {
  model: HouseModel;
  heading?: boolean;
}) {
  const all = useMemo(() => roomSummaries(model), [model]);
  const [query, setQuery] = useState("");
  const shown = useMemo(() => matchRooms(all, query), [all, query]);
  const coverage = useMemo(() => areaCoverage(all), [all]);

  return (
    <div>
      {heading && (
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
          Rooms ({all.length})
        </h2>
      )}

      <label className="mb-3 block">
        <span className="sr-only">Filter rooms by number, name or floor finish</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter — try a name, a number, or “tile”"
          className="w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        />
      </label>

      {shown.length === 0 && (
        <p className="py-4 text-sm text-neutral-500">No room matches “{query}”.</p>
      )}

      {model.levels.map((level) => {
        const rooms = shown.filter((r) => r.level === level.id);
        if (rooms.length === 0) return null;
        return (
          <section key={level.id} className="mb-6">
            <h3 className="mb-2 font-medium text-neutral-900">
              {level.name}
              <span className="ml-2 text-xs font-normal text-neutral-500">
                {level.conditionedSF.toLocaleString()} SF conditioned
              </span>
            </h3>
            <ul className="space-y-1.5">
              {rooms.map((room) => (
                <Row key={room.num} room={room} />
              ))}
            </ul>
          </section>
        );
      })}

      {/*
        Derived, not written down. The walk-mode HUD carried this as the string
        "21 of 37 rooms have a traced area" and was wrong on both numbers.
      */}
      <p className="border-t border-black/5 pt-3 text-[11px] leading-relaxed text-neutral-500">
        <span className="font-medium text-neutral-700">
          {coverage.traced} of {coverage.total} rooms have a traced area.
        </span>{" "}
        The rest are bounded by a wall the extraction did not find, or carry no label on the drawing
        — so they say so rather than showing a number. An area marked{" "}
        <span className="font-medium text-neutral-700">shared</span> belongs to the whole space, not
        to that one room.
      </p>
    </div>
  );
}

function Row({ room }: { room: RoomSummary }) {
  const shared = room.sharedWith.length > 0;
  return (
    <li className="text-sm">
      <div className="flex items-baseline gap-2">
        <span className="w-9 shrink-0 font-mono text-xs text-neutral-500">{room.num}</span>
        <span className="text-neutral-900">{room.name}</span>
        <span className="ml-auto shrink-0 tabular-nums text-neutral-700">
          {room.areaSF === null ? (
            <span className="text-neutral-400">not traced</span>
          ) : shared ? (
            /*
             * "part of", not the bare figure. A shared region's area belongs to
             * the whole space, and STOR. 108 shares 493 SF with the living
             * room, the wet bar and a bathroom — a row reading "493 SF" beside
             * a storeroom is misread at a glance however it is annotated.
             */
            <span className="text-neutral-500">
              part of {Math.round(room.areaSF).toLocaleString()} SF
            </span>
          ) : (
            <>{Math.round(room.areaSF).toLocaleString()} SF</>
          )}
        </span>
      </div>
      <div className="ml-11 flex flex-wrap items-baseline gap-x-3 text-xs text-neutral-500">
        <span>{room.floorFinish.toLowerCase()}</span>
        {room.ceilingFt !== null && (
          <span
            title={
              room.ceilingFromLevel
                ? "The level's default — this room carries no tag"
                : "Stated on the reflected ceiling plan"
            }
          >
            {formatFeetInches(room.ceilingFt)} ceiling
            {room.ceilingFromLevel && <span className="text-neutral-400"> (level)</span>}
          </span>
        )}
        {shared && <span>with {room.sharedWith.join(", ")}</span>}
      </div>
    </li>
  );
}
