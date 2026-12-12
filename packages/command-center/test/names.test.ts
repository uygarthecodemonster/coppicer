import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LEAD_SLUG, MAX_SLUG_LENGTH, branchFor, checkShortName, childSlug, conductorHome, isAgentSlug, isMissionRef, isProjectSlug, projectSlugFor, slugOfBranch, worktreePathFor } from "../src/names.js";

describe("worker names a model may write", () => {
  // The kinds of names a lead writes when it splits a task. Both lists are pinned: too strict stops work, too loose
  // puts an unsafe string into a folder name and a git ref.
  const accepted = ["refunds", "adapter", "tests", "docs", "schema", "charges", "webhooks", "fixtures", "contract", "db", "ui", "qa", "e2e", "api2", "auth", "migrate1", "lintfix", "a1", "frontendrefactor", "x9y8z7w6v5u4t3s2"];
  const refused = [
    "Refunds", "REFUNDS", "refund-worker", "api_client", "docs writer", " refunds", "refunds ", "a", "1st", "9lives", "auth.", "v1.2", "refunds/..", "../etc", "..", ".", "",
    "frontendrefactors", "ünïcode", "tests\n", "refunds;rm", "$(id)", "a b", "work:er", "c:", "~home", "-rf", "--force", "@me", "refunds*",
  ];

  it("accepts short lower-case names", () => {
    for (const name of accepted) expect(checkShortName(name), name).toEqual({ ok: true });
  });

  it("refuses everything else and says what a valid name looks like", () => {
    for (const name of refused) {
      const check = checkShortName(name);
      expect(check.ok, JSON.stringify(name)).toBe(false);
      if (!check.ok) expect(check.error).toMatch(/2 to 16 characters: lower-case letters and digits only, starting with a letter/);
    }
    expect(checkShortName(undefined as unknown as string).ok).toBe(false);
  });

  it("refuses the names the team itself uses", () => {
    for (const name of ["lead", "team"]) {
      const check = checkShortName(name);
      expect(check).toEqual({ ok: false, error: `"${name}" is reserved for the team itself. Choose another worker name.` });
    }
  });

  it("refuses Windows device names, which cannot be folders", () => {
    for (const name of ["con", "prn", "aux", "nul", "com1", "com9", "lpt1", "lpt9"]) {
      const check = checkShortName(name);
      expect(check.ok, name).toBe(false);
      if (!check.ok) expect(check.error).toContain("Windows device name");
    }
    // Close to a device name, but an ordinary folder.
    for (const name of ["console", "null", "com10", "auxiliary", "printer"]) expect(checkShortName(name).ok, name).toBe(true);
  });
});

describe("slugs, branches and folders", () => {
  it("names a worker by its short name under the lead and by its lineage below that", () => {
    expect(childSlug(LEAD_SLUG, "adapter")).toEqual({ ok: true, slug: "adapter" });
    expect(childSlug("adapter", "refunds")).toEqual({ ok: true, slug: "adapter-refunds" });
    expect(childSlug("adapter-refunds", "retry")).toEqual({ ok: true, slug: "adapter-refunds-retry" });
  });

  it("gives two parents different slugs for the same short name", () => {
    const a = childSlug("adapter", "tests");
    const b = childSlug("docs", "tests");
    expect(a.ok && b.ok && a.slug !== b.slug).toBe(true);
  });

  it("refuses a bad name or an unknown parent with the reason", () => {
    expect(childSlug(LEAD_SLUG, "Refunds").ok).toBe(false);
    expect(childSlug(LEAD_SLUG, "team").ok).toBe(false);
    const orphan = childSlug("../lead", "refunds");
    expect(orphan).toEqual({ ok: false, error: `"../lead" is not an agent of this mission.` });
  });

  it("keeps a slug short enough to be a folder on Windows, however deep the tree", () => {
    const long = "frontendrefactor";
    const second = childSlug(long, long);
    const third = childSlug(`${long}-${long}`, long);
    expect(second.ok && third.ok && third.slug.length).toBe(MAX_SLUG_LENGTH);
    // A fourth level under three full-length names has no room left, and is told so.
    expect(childSlug(`${long}-${long}-${long}`, "db")).toEqual({ ok: false, error: `No worker can be named under "${long}-${long}-${long}": the tree is too deep here. Do the work in this agent instead.` });
    expect(childSlug("frontendrefactor-frontendrefactor-backend", "frontendrefactor")).toEqual({ ok: false, error: `"frontendrefactor" is too long this deep in the tree. Under "frontendrefactor-frontendrefactor-backend" a worker name can have at most 8 characters.` });
    expect(childSlug("frontendrefactor-frontendrefactor-backend", "tests")).toEqual({ ok: true, slug: "frontendrefactor-frontendrefactor-backend-tests" });
    expect(isAgentSlug("a".repeat(16) + "-" + "b".repeat(16) + "-" + "c".repeat(16) + "-dd")).toBe(false);
  });

  it("recognises only slugs it could have produced", () => {
    for (const slug of ["lead", "adapter", "adapter-refunds", "a1-b2-c3"]) expect(isAgentSlug(slug), slug).toBe(true);
    for (const slug of ["", "team", "adapter-", "-adapter", "adapter--refunds", "adapter-lead", "Adapter", "adapter/refunds", "adapter-con"]) expect(isAgentSlug(slug), slug).toBe(false);
  });

  it("puts the lead on the team branch and every other agent on a branch of its own", () => {
    expect(branchFor("m-7f3a", LEAD_SLUG)).toBe("conductor/m-7f3a/team");
    expect(branchFor("m-7f3a", "adapter-refunds")).toBe("conductor/m-7f3a/adapter-refunds");
    expect(slugOfBranch("m-7f3a", "conductor/m-7f3a/team")).toBe("lead");
    expect(slugOfBranch("m-7f3a", "conductor/m-7f3a/adapter-refunds")).toBe("adapter-refunds");
    for (const branch of ["main", "conductor/m-9999/team", "conductor/m-7f3a/lead", "conductor/m-7f3a/Adapter", "conductor/m-7f3a/a/b"]) expect(slugOfBranch("m-7f3a", branch), branch).toBeNull();
  });

  it("builds the folder from checked parts only", () => {
    const home = path.join(os.tmpdir(), "conductor-home");
    expect(worktreePathFor(home, "ledger-api", "m-7f3a", "adapter-refunds")).toBe(path.join(path.resolve(home), "worktrees", "ledger-api", "m-7f3a", "adapter-refunds"));
    expect(() => worktreePathFor(home, "ledger-api", "m-7f3a", "../../x")).toThrow("Invalid agent slug");
    expect(() => worktreePathFor(home, "..", "m-7f3a", "lead")).toThrow("Invalid project slug");
    expect(() => worktreePathFor(home, "ledger-api", "7f3a", "lead")).toThrow("Invalid mission id");
    expect(() => branchFor("m-7f3a/../x", "lead")).toThrow("Invalid mission id");
  });

  it("knows a mission id and a project slug when it sees one", () => {
    for (const ref of ["m-7f3a", "m-0e47", "m-abc123def456"]) expect(isMissionRef(ref), ref).toBe(true);
    for (const ref of ["7f3a", "m-7F3A", "m-7f", "m-7f3a/x", "m-", "M-7f3a", "m-abc123def4567"]) expect(isMissionRef(ref), ref).toBe(false);
    for (const slug of ["ledger-api", "api", "a", "storefront-2"]) expect(isProjectSlug(slug), slug).toBe(true);
    for (const slug of ["", "-api", "api-", "Ledger", "ledger_api", "ledger.api", "..", "nul", "a".repeat(41)]) expect(isProjectSlug(slug), slug).toBe(false);
  });
});

describe("the folder name of a project", () => {
  it("is the repository's name, made safe", () => {
    expect(projectSlugFor("ledger-api")).toBe("ledger-api");
    expect(projectSlugFor("Field_Notes.App")).toBe("field-notes-app");
    expect(projectSlugFor("  --weird  name!!  ")).toBe("weird-name");
    expect(projectSlugFor("日本語")).toBe("project");
    expect(projectSlugFor("NUL")).toBe("p-nul");
    expect(isProjectSlug(projectSlugFor("x".repeat(80)))).toBe(true);
  });

  it("adds a number when another owner's repository has the same name", () => {
    expect(projectSlugFor("api", ["api"])).toBe("api-2");
    expect(projectSlugFor("api", ["api", "api-2"])).toBe("api-3");
    const long = "x".repeat(40);
    const second = projectSlugFor(long, [long]);
    expect(second).toHaveLength(40);
    expect(second.endsWith("-2")).toBe(true);
    for (const name of ["ledger-api", "Field_Notes.App", "NUL", "api"]) expect(isProjectSlug(projectSlugFor(name, [projectSlugFor(name)])), name).toBe(true);
  });
});

describe("where Conductor keeps its files", () => {
  it("uses CONDUCTOR_HOME when it is set and .conductor in the home folder otherwise", () => {
    const custom = path.join(os.tmpdir(), "elsewhere");
    expect(conductorHome({ CONDUCTOR_HOME: custom })).toBe(path.resolve(custom));
    expect(conductorHome({ CONDUCTOR_HOME: "   " })).toBe(path.join(os.homedir(), ".conductor"));
    expect(conductorHome({})).toBe(path.join(os.homedir(), ".conductor"));
  });
});
