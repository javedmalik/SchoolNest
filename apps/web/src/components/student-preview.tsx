"use client";

import { useId, useState } from "react";
import { filterStudents, type StudentStatus } from "../lib/preview-data";
import { Button, Panel, StatusBadge } from "./ui";

export function StudentPreview() {
  const searchId = useId();
  const statusId = useId();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"All" | StudentStatus>("All");
  const filtered = filterStudents(search, status);
  return (
    <Panel>
      <div id="records" className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Recent admissions</h2>
        <span className="text-muted" role="status">{filtered.length} demo records</span>
      </div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="grid grow gap-1">
          <label htmlFor={searchId}>Search records</label>
          <input id={searchId} className="control w-full" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, ID or class" />
        </div>
        <div className="grid gap-1">
          <label htmlFor={statusId}>Status</label>
          <select id={statusId} className="control" value={status} onChange={(e) => {
            const value = e.target.value;
            if (value === "All" || value === "Active" || value === "Pending") setStatus(value);
          }}>
            <option>All</option><option>Active</option><option>Pending</option>
          </select>
        </div>
        <Button onClick={() => { setSearch(""); setStatus("All"); }}>Reset filters</Button>
      </div>
      <div className="table-scroll" role="region" aria-label="Synthetic admissions table" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Admission no.</th><th scope="col">Student</th><th scope="col">Class</th><th scope="col">Status</th></tr></thead>
          <tbody>{filtered.map((student) => <tr key={student.id}>
            <td className="font-medium text-primary">{student.id}</td><td>{student.name}</td><td>{student.classroom}</td>
            <td><StatusBadge tone={student.status === "Active" ? "success" : "warning"}>{student.status}</StatusBadge></td>
          </tr>)}
          {filtered.length === 0 && <tr><td colSpan={4} className="text-center text-muted">No matching demo records.</td></tr>}</tbody>
        </table>
      </div>
    </Panel>
  );
}
