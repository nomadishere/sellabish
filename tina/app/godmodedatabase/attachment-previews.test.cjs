const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const page = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const source = page.slice(page.indexOf("async function putSmall("), page.indexOf("function ryanAttachmentActive("));

function fixture({ failAt, missingAt } = {}) {
  const requests = [];
  const context = vm.createContext({
    TUS_OVER: 25 * 1024 * 1024,
    tusUpload: async () => { requests.push("resumable original"); },
    createImageBitmap: async () => ({ width: 1920, height: 1080 }),
    frameOf: async () => ({ s: {}, w: 1920, h: 1080 }),
    makeVariant: async (_source, _width, _height, size) => size === missingAt ? null : { size },
    api: async (url) => {
      requests.push(url);
      return url.endsWith(failAt ?? "/no-failure") ? { ok: false, status: 403 } : { ok: true, status: 200 };
    },
    updateRyanAttachment() {},
  });
  vm.runInContext(source, context);
  return { requests, upload: context.uploadItem };
}

test("both derivatives must be confirmed for a ready preview receipt", async () => {
  const complete = fixture();
  const partial = fixture({ failAt: ".thumb.jpg" });
  const failedToEncode = fixture({ missingAt: 1600 });
  for (const [run, expected] of [[complete, "ready"], [partial, "incomplete"], [failedToEncode, "incomplete"]]) {
    const photo = { mime: "image/jpeg", path: "private/photo.jpg", file: { size: 120 } };
    await run.upload(photo);
    assert.equal(photo.uploaded, true);
    assert.equal(photo.previewStatus, expected);
    assert.equal(run.requests[0], "/storage/v1/object/private/photo.jpg");
  }
});

test("resumable video and original-only voice memo keep their distinct receipts", async () => {
  const run = fixture({ failAt: ".thumb.jpg" });
  const video = { mime: "video/mp4", path: "private/video.mp4", file: { size: 30 * 1024 * 1024 } };
  await run.upload(video);
  assert.equal(video.previewStatus, "incomplete");
  assert.equal(run.requests[0], "resumable original");
  const voiceMemo = { mime: "audio/mp4", path: "private/voice.m4a", file: { size: 80 } };
  await run.upload(voiceMemo);
  assert.equal(voiceMemo.previewStatus, "unavailable");
  assert.deepEqual(run.requests.filter((url) => url.includes("voice.m4a")), ["/storage/v1/object/private/voice.m4a"]);
});


test("saved messages retain the preview receipt while older attachments keep their original label", () => {
  const marker = "\n[[ryan-attachments:";
  const context = vm.createContext({ryanAttachmentMarker: marker});
  const display = page.slice(page.indexOf("function ryanAttachmentDisplay("), page.indexOf("function composerRequest("));
  vm.runInContext(display, context);
  const files = [
    {name: "photo.jpg", previews: "ready"},
    {name: "video.mp4", previews: "incomplete"},
    {name: "voice.m4a", previews: "unavailable"},
    {name: "old.pdf"},
  ];
  assert.equal(
    context.ryanAttachmentDisplay("Review these"+marker+JSON.stringify(files)+"]]"),
    "Review these\nAttached: photo.jpg (2 image previews ready), video.mp4 (previews incomplete), voice.m4a (original only), old.pdf",
  );
});
