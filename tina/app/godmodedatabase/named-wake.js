(function (root) {
  "use strict";

  function createNamedWakeGate() {
    const quietRoutes = new Set();

    function read(text, agent) {
      const name = agent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const direct = new RegExp("^hey(?:\\s*,\\s*|\\s+)" + name + "(?:\\s*[,.!?:—-]\\s*|$)", "i");
      const message = text.trim();
      const address = direct.exec(message);
      const cue = address ? message.slice(address[0].length) : message;
      const quiet = /^(?:(?:can|could) you +)?(?:please[ ,]+)?(?:be quiet|stop listening)(?: for now)?(?:[ ,]+please)?[.!?]*$|^(?:please[ ,]+)?just listen(?:[ ,]+please)?[.!?]*$/i.test(cue);
      return { quiet, wake: Boolean(address) };
    }

    return {
      isQuietCue(text, agent) {
        return read(text, agent).quiet;
      },
      isQuiet(route) {
        return quietRoutes.has(route);
      },
      setQuiet(route, quiet) {
        if (quiet) quietRoutes.add(route);
        else quietRoutes.delete(route);
      },
      canSpeculate(route, text, agent) {
        return !quietRoutes.has(route) && !read(text, agent).quiet;
      },
      commit(route, text, agent) {
        const cue = read(text, agent);
        if (cue.quiet) {
          quietRoutes.add(route);
          return "quiet";
        }
        if (!quietRoutes.has(route)) return "reply";
        if (!cue.wake) return "hold";
        quietRoutes.delete(route);
        return "reply";
      },
    };
  }

  if (typeof module === "object" && module.exports) module.exports = createNamedWakeGate;
  else root.createNamedWakeGate = createNamedWakeGate;
})(globalThis);
