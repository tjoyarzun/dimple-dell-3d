import type { HouseModel } from "../model/schema";

/**
 * The accessible equivalent of the walkthrough.
 *
 * A first-person 3D view cannot be made usable without a mouse or without
 * sight. This list conveys the building's whole programme as semantic HTML —
 * every room, its number, level and finish — and is fully keyboard reachable.
 * It is a mitigation, not an equivalent, and the README says so plainly.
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
  return (
    <div>
      {heading && (
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-500">
          Rooms ({model.rooms.length})
        </h2>
      )}
      {model.levels.map((level) => {
        const rooms = model.rooms.filter((r) => r.level === level.id);
        if (rooms.length === 0) return null;
        return (
          <section key={level.id} className="mb-6">
            <h3 className="mb-2 font-medium text-neutral-900">
              {level.name}
              <span className="ml-2 text-xs font-normal text-neutral-500">
                {level.conditionedSF.toLocaleString()} SF conditioned
              </span>
            </h3>
            <ul className="space-y-1">
              {rooms.map((room) => (
                <li key={room.num} className="flex items-baseline gap-2 text-sm">
                  <span className="w-9 shrink-0 font-mono text-xs text-neutral-500">
                    {room.num}
                  </span>
                  <span className="text-neutral-900">{room.name}</span>
                  <span className="ml-auto text-xs text-neutral-500">{room.floorFinish}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
