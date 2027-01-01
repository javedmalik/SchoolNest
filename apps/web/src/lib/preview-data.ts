// All values are synthetic; no endpoint, authentication or persistent storage.
export const students = [
  { id: "DEMO-001", name: "Demo Student A", classroom: "VIII-A", status: "Active" },
  { id: "DEMO-002", name: "Demo Student B", classroom: "VII-B", status: "Active" },
  { id: "DEMO-003", name: "Demo Student C", classroom: "IX-A", status: "Pending" },
  { id: "DEMO-004", name: "Demo Student D", classroom: "VI-C", status: "Active" },
] as const;

export type StudentStatus = (typeof students)[number]["status"];

export function filterStudents(search: string, status: "All" | StudentStatus) {
  const query = search.trim().toLowerCase();
  return students.filter((student) =>
    (status === "All" || student.status === status) &&
    [student.name, student.id, student.classroom].some((v) => v.toLowerCase().includes(query)),
  );
}
