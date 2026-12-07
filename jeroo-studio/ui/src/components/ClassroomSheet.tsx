import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, CircleX, FileDown, FileUp, GraduationCap, Loader2, Send, X } from "lucide-react";
import { activeAssignment, useStore } from "../state/store";
import { classroomCsv, classroomGrade, classroomPublish, classroomSubmit, type GradeRow } from "../lib/api";
import { filesToInFiles, saveBytes, textToB64 } from "../lib/files";
import { useDialog } from "./useDialog";

// Names are remembered on this computer only (try/catch: storage may be off).
const remember = (k: string, v?: string) => {
  try {
    if (v === undefined) return localStorage.getItem(k) ?? "";
    localStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
  return v ?? "";
};

const msg = (e: unknown) => String(e instanceof Error ? e.message : e);

/** Classroom (M15): assignments travel as files, no server.
 * Student: open the teacher's .jassign, do it, Submit writes a .jsubmit.
 * Teacher: publish the checked assignment as a .jassign; open the
 * students' .jsubmit files and every one is checked again here. */
export default function ClassroomSheet() {
  const open = useStore((s) => s.classroomOpen);
  const setOpen = useStore((s) => s.setClassroomOpen);
  const close = useCallback(() => setOpen(false), [setOpen]);
  const dialog = useDialog(open, close);
  const a = useStore(activeAssignment);
  const [tab, setTab] = useState<"student" | "teacher">("student");

  useEffect(() => {
    // A classroom assignment opens on the student side, anything else on the teacher side.
    if (open) setTab((a?.classroom && !a.classroom.mine) || !a ? "student" : "teacher");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  const tabs = [
    { id: "student" as const, label: "Student" },
    { id: "teacher" as const, label: "Teacher" },
  ];
  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} className="sheet glass classroom-sheet" role="dialog" aria-modal="true" aria-labelledby="class-title">
        <header className="flex items-center gap-3">
          <GraduationCap size={20} aria-hidden />
          <h2 id="class-title" className="text-lg font-semibold">
            Classroom
          </h2>
          <button type="button" className="icon-btn ml-auto" onClick={close} aria-label="Close classroom">
            <X size={16} aria-hidden />
          </button>
        </header>
        <div className="class-tabs" role="tablist" aria-label="Classroom side">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`class-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`class-panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              className="class-tab"
              onClick={() => setTab(t.id)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  const next = t.id === "student" ? "teacher" : "student";
                  setTab(next);
                  document.getElementById(`class-tab-${next}`)?.focus();
                }
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`class-panel-${tab}`} aria-labelledby={`class-tab-${tab}`}>
          {tab === "student" ? <StudentSide /> : <TeacherSide />}
        </div>
      </div>
    </div>
  );
}

function StudentSide() {
  const a = useStore(activeAssignment);
  const project = useStore((s) => s.project);
  const replaceActive = useStore((s) => s.replaceActive);
  const importInFiles = useStore((s) => s.importInFiles);
  const select = useStore((s) => s.select);
  const toast = useStore((s) => s.toast);
  const [name, setName] = useState(() => remember("jeroo.student"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const c = a?.classroom && !a.classroom.mine ? a.classroom : null;
  const others = (project?.assignments ?? []).filter((x) => x.classroom && !x.classroom.mine && x.name !== a?.name);

  const openPack = async () => {
    const files = input.current?.files;
    if (!files?.length) return;
    const list = await filesToInFiles([...files]);
    input.current!.value = "";
    await importInFiles(list);
  };
  const submit = async () => {
    if (!a) return;
    setBusy(true);
    setError(null);
    try {
      remember("jeroo.student", name.trim());
      const r = await classroomSubmit(a, name);
      const where = await saveBytes(r.file.name, r.file.data, "jsubmit");
      if (where) {
        replaceActive(r.assignment);
        toast(`Saved ${r.file.name}. Hand it in the way your teacher asked (for example, upload it to the class).`, "ok");
      }
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="class-body">
      {c ? (
        <section className="class-card" aria-labelledby="class-assign">
          <h3 id="class-assign" className="text-base font-semibold">
            {c.title}
          </h3>
          <p className="text-sm text-[var(--text-dim)]">
            From {c.teacher}
            {c.due ? `, due ${c.due}` : ""}. Published {c.published}.
          </p>
          {c.notes && <p className="class-notes">{c.notes}</p>}
          <p className="text-sm">
            The map{a!.maps.length === 1 ? " is" : "s are"} loaded: {a!.maps.map((m) => m.name).join(", ")}. The PDF with the
            instructions is under Review.
          </p>
          {c.submitted && (
            <p className="text-sm text-[var(--ok)]">
              <CircleCheck size={14} aria-hidden className="inline" /> Submitted {c.submitted}. You can submit again; your teacher
              keeps the latest.
            </p>
          )}
          <label className="class-field">
            <span>Your name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="First and last name" />
          </label>
          {error && (
            <p className="settings-error" role="alert">
              {error}
            </p>
          )}
          <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={busy || !name.trim()}>
            {busy ? <Loader2 size={15} className="spin" aria-hidden /> : <Send size={15} aria-hidden />} Submit
          </button>
          <p className="text-xs text-[var(--text-dim)]">
            Submit saves a .jsubmit file with your code. Your teacher opens it in Jeroo Studio, which runs it on the assignment's maps
            again.
          </p>
        </section>
      ) : (
        <section className="class-card">
          <p className="text-sm">
            {a ? `${a.name} is not a classroom assignment.` : "No assignment is open."} Open the assignment file (.jassign) your
            teacher shared: the map, goal and instructions come with it.
          </p>
        </section>
      )}
      {others.length > 0 && (
        <section aria-labelledby="class-others">
          <h3 id="class-others" className="settings-h">
            Other classroom assignments
          </h3>
          <ul className="class-list">
            {others.map((x) => (
              <li key={x.name}>
                <button type="button" className="chip" onClick={() => select(x.name)}>
                  {x.classroom!.title}
                  {x.classroom!.due ? ` (due ${x.classroom!.due})` : ""}
                  {x.classroom!.submitted ? ", submitted" : ""}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <button type="button" className="btn" onClick={() => input.current?.click()}>
        <FileUp size={15} aria-hidden /> Open an assignment file
      </button>
      <input ref={input} type="file" hidden multiple accept=".jassign" onChange={() => void openPack()} aria-label="Assignment file to open" />
    </div>
  );
}

function TeacherSide() {
  const a = useStore(activeAssignment);
  const project = useStore((s) => s.project);
  const replaceActive = useStore((s) => s.replaceActive);
  const toast = useStore((s) => s.toast);
  const [title, setTitle] = useState(a?.classroom?.title ?? a?.name.replace(/_/g, " ") ?? "");
  const [teacher, setTeacher] = useState(() => a?.classroom?.teacher || remember("jeroo.teacher"));
  const [due, setDue] = useState(a?.classroom?.due ?? "");
  const [notes, setNotes] = useState(a?.classroom?.notes ?? "");
  const [starter, setStarter] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<GradeRow[] | null>(null);
  const [grading, setGrading] = useState(false);
  const subs = useRef<HTMLInputElement>(null);

  const publish = async () => {
    if (!a) return;
    setBusy(true);
    setError(null);
    try {
      remember("jeroo.teacher", teacher.trim());
      const r = await classroomPublish(a, { title, teacher, due: due || null, notes, starter_code: starter });
      const where = await saveBytes(r.file.name, r.file.data, "jassign");
      if (where) {
        replaceActive(r.assignment);
        toast(`Saved ${r.file.name}. Share it with your class; keep this project to grade the submissions.`, "ok");
      }
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };
  const grade = async () => {
    const files = subs.current?.files;
    if (!files?.length || !project) return;
    setGrading(true);
    setError(null);
    try {
      const list = await filesToInFiles([...files]);
      subs.current!.value = "";
      setRows((await classroomGrade(project, list)).rows);
    } catch (e) {
      setError(msg(e));
    } finally {
      setGrading(false);
    }
  };
  const csv = async () => {
    if (!rows) return;
    const r = await classroomCsv(rows);
    await saveBytes("grades.csv", textToB64(r.csv), "csv");
  };
  const passed = rows?.filter((r) => r.status === "pass").length ?? 0;

  return (
    <div className="class-body">
      <section className="class-card" aria-labelledby="class-publish">
        <h3 id="class-publish" className="text-base font-semibold">
          Publish {a ? a.name : "an assignment"}
        </h3>
        {!a ? (
          <p className="text-sm">Open the assignment's PDF and .jev map first (Open files), run Analyze, and check it in Review.</p>
        ) : (
          <>
            <p className="text-sm text-[var(--text-dim)]">
              Students get the PDF, {a.maps.length} map{a.maps.length === 1 ? "" : "s"}, the goal and the rules you confirmed.
              {a.classroom ? " Publishing again keeps the same assignment, so earlier submissions still match." : ""}
            </p>
            <label className="class-field">
              <span>Title</span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="class-field">
              <span>Your name</span>
              <input className="input" value={teacher} onChange={(e) => setTeacher(e.target.value)} autoComplete="name" />
            </label>
            <label className="class-field">
              <span>Due date (optional)</span>
              <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
            <label className="class-field">
              <span>Instructions for students (optional)</span>
              <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={starter} onChange={(e) => setStarter(e.target.checked)} /> Give students the current code as
              a starting point
            </label>
            <button type="button" className="btn btn-primary" onClick={() => void publish()} disabled={busy}>
              {busy ? <Loader2 size={15} className="spin" aria-hidden /> : <FileDown size={15} aria-hidden />} Publish assignment file
            </button>
          </>
        )}
      </section>

      <section className="class-card" aria-labelledby="class-grade">
        <h3 id="class-grade" className="text-base font-semibold">
          Grade submissions
        </h3>
        <p className="text-sm text-[var(--text-dim)]">
          Open the students' .jsubmit files. Each one is run again here, with both simulators, on your copy of the assignment;
          nothing a student's file claims is trusted.
        </p>
        <button type="button" className="btn" onClick={() => subs.current?.click()} disabled={grading || !project}>
          {grading ? <Loader2 size={15} className="spin" aria-hidden /> : <FileUp size={15} aria-hidden />} Open submissions
        </button>
        <input ref={subs} type="file" hidden multiple accept=".jsubmit" onChange={() => void grade()} aria-label="Submission files to grade" />
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
        {rows && (
          <>
            <p className="text-sm" role="status">
              {passed} of {rows.length} submission{rows.length === 1 ? "" : "s"} pass.
            </p>
            <div className="class-table-wrap">
              <table className="class-table">
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Assignment</th>
                    <th scope="col">Result</th>
                    <th scope="col">Checks</th>
                    <th scope="col">Problems</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.file}>
                      <td>{r.student || r.file}</td>
                      <td>{r.title}</td>
                      <td>
                        {r.status === "pass" ? (
                          <span className="text-[var(--ok)]">
                            <CircleCheck size={14} aria-hidden className="inline" /> Pass
                          </span>
                        ) : (
                          <span className="text-[var(--bad)]">
                            <CircleX size={14} aria-hidden className="inline" />{" "}
                            {r.status === "fail" ? "Fail" : r.status === "no_assignment" ? "Unknown assignment" : "Unreadable"}
                          </span>
                        )}
                      </td>
                      <td>{r.checks_total ? `${r.checks_passed}/${r.checks_total}` : ""}</td>
                      <td className="text-xs">{r.problems.join("; ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" className="btn" onClick={() => void csv()}>
              <FileDown size={15} aria-hidden /> Save grades as CSV
            </button>
          </>
        )}
      </section>
    </div>
  );
}
