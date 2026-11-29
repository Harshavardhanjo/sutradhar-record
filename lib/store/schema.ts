// Request-body schema for the project snapshot the client POSTs to /api/projects and /api/share (M5).
// Lenient on purpose: projects saved by older builds live in people's localStorage, so unknown fields
// are kept and only the fields the server reads are checked. Caps keep one body from storing junk.
import { z } from "zod";
import type { Project } from "../types";

const uuid = z.uuid();
const str = (max: number) => z.string().max(max);

const Segment = z.looseObject({
  id: str(100),
  text: str(20_000),
  startMs: z.number(),
  endMs: z.number(),
});

const Take = z.looseObject({
  id: uuid,
  idx: z.number().int().min(0).max(10_000),
  parentTakeId: uuid.nullish(),
  startedAt: str(100),
  endedAt: str(100).optional(),
  durationMs: z.number().min(0).optional(),
  segments: z.array(Segment).max(5_000),
  coverage: z.record(z.string(), z.looseObject({ status: z.enum(["said", "maybe", "missing", "forbidden"]) })),
});

const Item = z.looseObject({
  id: str(200),
  kind: str(50),
  textRequired: str(2_000),
  matchMode: z.enum(["exact", "semantic", "forbidden"]),
  required: z.boolean(),
});

const Beat = z.looseObject({ id: str(200), title: str(500) });

export const ProjectBody = z.looseObject({
  id: uuid,
  title: str(2_000),
  createdAt: str(100).optional(),
  brief: z.object({ rawText: str(200_000), source: z.enum(["paste", "upload", "voice"]) }).optional(),
  items: z.array(Item).max(500),
  beats: z.array(Beat).max(200),
  takes: z.array(Take).max(300),
  // `taught` (N3 "I said it") must survive the server copy: taught rows never apply to codes, prices or links
  confusions: z.array(z.object({ heard: str(200), canonical: str(200), taught: z.boolean().optional() })).max(500).default([]),
  isDemo: z.boolean().optional(),
});

/** Thrown for a request the client got wrong (bad body, a take id that belongs to another project). */
export class StoreError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export function parseProject(raw: unknown): Project {
  const r = ProjectBody.safeParse(raw);
  if (!r.success) {
    const where = r.error.issues[0]?.path.join(".") || "body";
    throw new StoreError(`Invalid project (${where}).`);
  }
  return r.data as unknown as Project;
}
