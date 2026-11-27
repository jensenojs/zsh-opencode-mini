// Pin the mini's current session as the one C-x resumes.
//
// The launcher resumes whatever id sits in the state dir's `main-session`
// pointer. `/new` in the composer creates a fresh session but never touches
// that pointer, so the next summon reads the stale id and the old, oversized
// conversation comes back — the very thing `/new` was meant to get away from.
//
// This extension keeps the pointer in step with whatever session the mini's own
// agent is currently talking in: after `/new`, the next request pins the new id
// and the following summon opens it. The old session is left in the database
// (the user may still be reading it); it is simply no longer the resume target.

export default {
  id: "zom-main-session",
  async setup(ctx, host = {}) {
    if (typeof host.session?.pin !== "function" || typeof host.session?.get !== "function") {
      host.report?.("host missing session.pin/get — companion build is too old")
      return
    }
    // Only a change of session earns a write: pinning the same id on every
    // request would rewrite the pointer thousands of times an hour for nothing.
    let current
    ctx.session.hook("context", (event) => {
      // Only the mini's own conversation is the resume target. A subagent runs
      // as its own session and must never become the pointer.
      if (event.agent !== host.agent) return
      const id = event.sessionID
      if (!id || id === current) return
      // parentID is not on the event, so ask the session: a child session (a
      // subagent spawned under the same agent) is not the conversation the user
      // returns to, and pinning it would make the next summon open the child.
      const run = async () => {
        const session = await host.session.get(id)
        if (!session || session.parentID) return
        current = id
        host.session.pin(id)
      }
      // Fire-and-forget: the request this hook belongs to must not wait on a
      // session lookup plus a file write.
      run().catch((e) => host.report?.(`main-session pin failed: ${e?.message ?? e}`))
    })
  },
}
