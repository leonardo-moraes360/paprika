import {
  bakeRigOps,
  round4,
  SPRITE_MAX_BONES,
  type Document,
  type Op,
  type SpriteBone,
  type SpriteBonePose,
  type SpriteFramePose,
  type SpriteNode,
  type SpriteRig,
} from "@paprika/core";

function spriteOf(doc: Document | null, spriteId: string): SpriteNode | null {
  const n = doc?.nodes[spriteId];
  return n?.type === "sprite" ? n : null;
}

function nextBoneId(bones: readonly SpriteBone[]): string {
  const used = new Set(bones.map((b) => b.id));
  for (let i = 1; i <= SPRITE_MAX_BONES + 10; i++) {
    const id = `bone-${i}`;
    if (!used.has(id)) return id;
  }
  return `bone-${Date.now()}`;
}

function cleanPoses(
  poses: Record<string, SpriteFramePose>,
  validBones: Set<string>,
): Record<string, SpriteFramePose> {
  const out: Record<string, SpriteFramePose> = {};
  for (const [k, fp] of Object.entries(poses).sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const next: SpriteFramePose = {};
    for (const [bid, p] of Object.entries(fp)) {
      if (!validBones.has(bid)) continue;
      const entry: SpriteBonePose = {};
      if (p.dx) entry.dx = round4(p.dx);
      if (p.dy) entry.dy = round4(p.dy);
      if (p.rotation) entry.rotation = round4(p.rotation);
      if (Object.keys(entry).length > 0) next[bid] = entry;
    }
    if (Object.keys(next).length > 0) out[k] = next;
  }
  return out;
}

export function addBoneOps(
  doc: Document | null,
  spriteId: string,
  parentId: string | null,
): { ops: Op[]; boneId: string } | null {
  const sprite = spriteOf(doc, spriteId);
  if (!sprite) return null;
  const cur: SpriteRig = sprite.rig ?? { bones: [], poses: {} };
  if (cur.bones.length >= SPRITE_MAX_BONES) return null;
  const parent = parentId ? cur.bones.find((b) => b.id === parentId) ?? null : null;
  const boneId = nextBoneId(cur.bones);
  const length = Math.max(2, Math.min(sprite.gridWidth, Math.round(Math.min(sprite.gridWidth, sprite.gridHeight) / 4)));
  const bone: SpriteBone = parent
    ? {
        id: boneId,
        name: `Bone ${cur.bones.length + 1}`,
        parentId: parent.id,
        x: round4(parent.length || 2),
        y: 0,
        rotation: 0,
        length,
      }
    : {
        id: boneId,
        name: cur.bones.length === 0 ? "Root" : `Root ${cur.bones.length + 1}`,
        parentId: null,
        x: Math.floor(sprite.gridWidth / 2),
        y: Math.floor(sprite.gridHeight / 2),
        rotation: -90,
        length,
      };
  const rig: SpriteRig = { bones: [...cur.bones, bone], poses: cur.poses };
  return {
    boneId,
    ops: [{ op: "update", id: sprite.id, props: { rig } }],
  };
}

export function deleteBoneOps(
  doc: Document | null,
  spriteId: string,
  boneId: string,
): Op[] | null {
  const sprite = spriteOf(doc, spriteId);
  if (!sprite?.rig) return null;
  const target = sprite.rig.bones.find((b) => b.id === boneId);
  if (!target) return null;
  const remaining = sprite.rig.bones
    .filter((b) => b.id !== boneId)
    .map((b) => (b.parentId === boneId ? { ...b, parentId: target.parentId } : b));

  const ops: Op[] = [];
  for (const lid of sprite.children) {
    const layer = doc?.nodes[lid];
    if (layer?.type === "sprite_layer" && layer.boneId === boneId) {
      ops.push({ op: "update", id: lid, props: { boneId: null } });
    }
  }
  if (remaining.length === 0) {
    ops.push({ op: "update", id: sprite.id, props: { rig: null } });
  } else {
    const valid = new Set(remaining.map((b) => b.id));
    ops.push({
      op: "update",
      id: sprite.id,
      props: { rig: { bones: remaining, poses: cleanPoses(sprite.rig.poses, valid) } },
    });
  }
  return ops;
}

export function updateBoneOps(
  doc: Document | null,
  spriteId: string,
  boneId: string,
  patch: Partial<Pick<SpriteBone, "name" | "parentId" | "x" | "y" | "rotation" | "length">>,
): Op[] | null {
  const sprite = spriteOf(doc, spriteId);
  if (!sprite?.rig) return null;
  const idx = sprite.rig.bones.findIndex((b) => b.id === boneId);
  if (idx < 0) return null;
  const cur = sprite.rig.bones[idx]!;
  if (patch.parentId !== undefined && patch.parentId !== null) {
    if (patch.parentId === boneId) return null;
    const byId = new Map(sprite.rig.bones.map((b) => [b.id, b]));
    let walk: string | null = patch.parentId;
    while (walk !== null) {
      if (walk === boneId) return null;
      walk = byId.get(walk)?.parentId ?? null;
    }
  }
  const next: SpriteBone = {
    ...cur,
    ...(patch.name !== undefined && patch.name.trim() ? { name: patch.name.trim().slice(0, 100) } : {}),
    ...(patch.parentId !== undefined ? { parentId: patch.parentId } : {}),
    ...(patch.x !== undefined ? { x: round4(Math.min(10_000, Math.max(-10_000, patch.x))) } : {}),
    ...(patch.y !== undefined ? { y: round4(Math.min(10_000, Math.max(-10_000, patch.y))) } : {}),
    ...(patch.rotation !== undefined ? { rotation: round4(Math.min(3600, Math.max(-3600, patch.rotation))) } : {}),
    ...(patch.length !== undefined ? { length: round4(Math.min(1024, Math.max(0, patch.length))) } : {}),
  };
  const bones = sprite.rig.bones.map((b, i) => (i === idx ? next : b));
  return [{ op: "update", id: sprite.id, props: { rig: { bones, poses: sprite.rig.poses } } }];
}

export function poseBoneOps(
  doc: Document | null,
  spriteId: string,
  frame: number,
  boneId: string,
  patch: Partial<SpriteBonePose> | null,
): Op[] | null {
  const sprite = spriteOf(doc, spriteId);
  if (!sprite?.rig) return null;
  if (frame < 0 || frame >= sprite.frames.length) return null;
  if (!sprite.rig.bones.some((b) => b.id === boneId)) return null;
  const fKey = String(frame);
  const nextPoses: Record<string, SpriteFramePose> = { ...sprite.rig.poses };
  const framePose: SpriteFramePose = { ...(nextPoses[fKey] ?? {}) };
  if (patch === null) {
    delete framePose[boneId];
  } else {
    const prev = framePose[boneId] ?? {};
    const merged: SpriteBonePose = {
      ...(prev.dx !== undefined ? { dx: prev.dx } : {}),
      ...(prev.dy !== undefined ? { dy: prev.dy } : {}),
      ...(prev.rotation !== undefined ? { rotation: prev.rotation } : {}),
      ...(patch.dx !== undefined ? { dx: round4(Math.min(10_000, Math.max(-10_000, patch.dx))) } : {}),
      ...(patch.dy !== undefined ? { dy: round4(Math.min(10_000, Math.max(-10_000, patch.dy))) } : {}),
      ...(patch.rotation !== undefined ? { rotation: round4(Math.min(3600, Math.max(-3600, patch.rotation))) } : {}),
    };
    if (!merged.dx) delete merged.dx;
    if (!merged.dy) delete merged.dy;
    if (!merged.rotation) delete merged.rotation;
    if (Object.keys(merged).length === 0) delete framePose[boneId];
    else framePose[boneId] = merged;
  }
  if (Object.keys(framePose).length === 0) delete nextPoses[fKey];
  else nextPoses[fKey] = framePose;
  const valid = new Set(sprite.rig.bones.map((b) => b.id));
  return [
    {
      op: "update",
      id: sprite.id,
      props: { rig: { bones: sprite.rig.bones, poses: cleanPoses(nextPoses, valid) } },
    },
  ];
}

export function resetFramePoseOps(
  doc: Document | null,
  spriteId: string,
  frame: number,
): Op[] | null {
  const sprite = spriteOf(doc, spriteId);
  if (!sprite?.rig) return null;
  const fKey = String(frame);
  if (!sprite.rig.poses[fKey]) return null;
  const nextPoses: Record<string, SpriteFramePose> = { ...sprite.rig.poses };
  delete nextPoses[fKey];
  const valid = new Set(sprite.rig.bones.map((b) => b.id));
  return [
    {
      op: "update",
      id: sprite.id,
      props: { rig: { bones: sprite.rig.bones, poses: cleanPoses(nextPoses, valid) } },
    },
  ];
}

export function bindLayerOps(layerId: string, boneId: string | null): Op[] {
  return [{ op: "update", id: layerId, props: { boneId } }];
}

export function bakeRigFrameOps(doc: Document | null, spriteId: string, frame: number): Op[] | null {
  if (!doc) return null;
  try {
    const plan = bakeRigOps(doc, spriteId, { frames: [frame], keepRig: true });
    return plan.ops.length > 0 ? (plan.ops as Op[]) : null;
  } catch {
    return null;
  }
}

export function bakeRigAllOps(doc: Document | null, spriteId: string): Op[] | null {
  if (!doc) return null;
  try {
    const plan = bakeRigOps(doc, spriteId, { keepRig: false });
    return plan.ops.length > 0 ? (plan.ops as Op[]) : null;
  } catch {
    return null;
  }
}
