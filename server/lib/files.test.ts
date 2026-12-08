import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, USER_QUOTA_BYTES, checkUpload, displayName, isAllowedMime, objectPath, parseObjectPath, safeObjectName } from "./files";

const USER = "0b8f1c2e-1111-4222-8333-444455556666";
const FILE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("upload helpers", () => {
  it("allows the same types as the bucket and nothing executable", () => {
    for (const ok of ["image/png", "video/mp4", "audio/mpeg", "text/markdown", "application/pdf", "application/zip", "application/json", "IMAGE/JPEG"]) expect(isAllowedMime(ok)).toBe(true);
    for (const bad of ["application/x-msdownload", "application/javascript", "application/octet-stream", "", "text"]) expect(isAllowedMime(bad)).toBe(false);
  });
  it("makes storage-safe object names and keeps the display name", () => {
    expect(safeObjectName("../../etc/passwd")).toBe("passwd");
    expect(safeObjectName("گزارش نهایی.pdf")).toBe("pdf");
    expect(safeObjectName("My File (1).png")).toBe("My_File_1_.png");
    expect(safeObjectName("....")).toBe("file");
    expect(displayName("C:\\docs\\گزارش نهایی.pdf")).toBe("گزارش نهایی.pdf");
  });
  it("checks size, type and quota", () => {
    expect(checkUpload({ size: 1000, type: "image/png", usedBytes: 0 })).toEqual({ ok: true });
    expect(checkUpload({ size: 0, type: "image/png", usedBytes: 0 })).toEqual({ ok: false, status: 400, code: "INVALID_FILE_SIZE" });
    expect(checkUpload({ size: MAX_FILE_BYTES + 1, type: "image/png", usedBytes: 0 })).toEqual({ ok: false, status: 413, code: "FILE_TOO_LARGE" });
    expect(checkUpload({ size: 10, type: "application/x-msdownload", usedBytes: 0 })).toEqual({ ok: false, status: 415, code: "FILE_TYPE_NOT_ALLOWED" });
    expect(checkUpload({ size: 10, type: "image/png", usedBytes: USER_QUOTA_BYTES - 5 })).toEqual({ ok: false, status: 413, code: "STORAGE_QUOTA_EXCEEDED" });
  });
  it("round-trips object paths and rejects other members' or malformed paths", () => {
    const path = objectPath(USER, FILE, "report v2.pdf");
    expect(path).toBe(`${USER}/${FILE}-report_v2.pdf`);
    expect(parseObjectPath(USER, path)).toEqual({ fileId: FILE, fileName: `${FILE}-report_v2.pdf` });
    expect(parseObjectPath("someone-else", path)).toBeNull();
    expect(parseObjectPath(USER, `${USER}/../x`)).toBeNull();
    expect(parseObjectPath(USER, 42)).toBeNull();
  });
});
