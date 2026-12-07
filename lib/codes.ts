import { randomBytes } from "node:crypto";

/** 8-character tracking code for short links, e.g. /go/a7Kx2mPq. */
export const newCode = () => randomBytes(9).toString("base64url").replace(/[-_]/g, "x").slice(0, 8);
