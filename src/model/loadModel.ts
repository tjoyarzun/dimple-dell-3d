/**
 * The only way the app gets a model. Parses through zod and THROWS on failure.
 *
 * No defaults, no partial model, no optional-chaining around missing geometry.
 * The architecture's central claim is that house.model.json is trustworthy;
 * that only holds if a violation stops the app with the error visible rather
 * than rendering half a house. See CLAUDE.md.
 */
import raw from "./house.model.json";
import { HouseModel } from "./schema";

export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelError";
  }
}

export function parseModel(input: unknown): HouseModel {
  const result = HouseModel.safeParse(input);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new ModelError(
      `house.model.json failed validation (${result.error.issues.length} issue(s)):\n${issues}`,
    );
  }
  return result.data;
}

let cached: HouseModel | null = null;

/** The house. Parsed once; throws on the first call if the model is invalid. */
export function loadModel(): HouseModel {
  if (cached === null) cached = parseModel(raw);
  return cached;
}

/** Lowest floor elevation, used to lift the model above y=0 in the scene. */
export function groundElevation(model: HouseModel): number {
  return Math.min(...model.levels.map((l) => l.elevation));
}

export function levelById(model: HouseModel, id: string) {
  const level = model.levels.find((l) => l.id === id);
  if (!level) throw new ModelError(`unknown level "${id}"`);
  return level;
}

export function frameById(model: HouseModel, id: string) {
  const frame = model.frames.find((f) => f.id === id);
  if (!frame) throw new ModelError(`unknown frame "${id}"`);
  return frame;
}
