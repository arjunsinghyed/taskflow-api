import type { Pool } from 'pg';
import type {
  CreateTaskInput,
  ListTasksQuery,
  Page,
  Task,
  TaskStatus,
  UpdateTaskInput,
} from './task.schema';

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  due_date: Date | null;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = 'id, title, description, status, due_date, created_at, updated_at';

const toTask = (row: TaskRow): Task => ({
  id: row.id,
  title: row.title,
  description: row.description,
  status: row.status,
  dueDate: row.due_date?.toISOString() ?? null,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

/** Maps API field names to columns; also acts as an allow-list for dynamic UPDATEs. */
const UPDATABLE_COLUMNS = {
  title: 'title',
  description: 'description',
  status: 'status',
  dueDate: 'due_date',
} as const satisfies Record<keyof UpdateTaskInput, string>;

export interface TaskStore {
  list(query: ListTasksQuery): Promise<Page<Task>>;
  findById(id: string): Promise<Task | null>;
  create(input: CreateTaskInput): Promise<Task>;
  update(id: string, input: UpdateTaskInput): Promise<Task | null>;
  delete(id: string): Promise<boolean>;
}

export class TaskRepository implements TaskStore {
  constructor(private readonly db: Pool) {}

  async list({ status, limit, offset }: ListTasksQuery): Promise<Page<Task>> {
    const filter = status ? 'WHERE status = $1' : '';
    const filterParams = status ? [status] : [];
    const n = filterParams.length;

    const [rows, count] = await Promise.all([
      this.db.query<TaskRow>(
        `SELECT ${COLUMNS} FROM tasks ${filter}
         ORDER BY created_at DESC LIMIT $${n + 1} OFFSET $${n + 2}`,
        [...filterParams, limit, offset],
      ),
      this.db.query<{ total: string }>(
        `SELECT COUNT(*) AS total FROM tasks ${filter}`,
        filterParams,
      ),
    ]);

    return {
      items: rows.rows.map(toTask),
      total: Number(count.rows[0]?.total ?? 0),
      limit,
      offset,
    };
  }

  async findById(id: string): Promise<Task | null> {
    const { rows } = await this.db.query<TaskRow>(
      `SELECT ${COLUMNS} FROM tasks WHERE id = $1`,
      [id],
    );
    return rows[0] ? toTask(rows[0]) : null;
  }

  async create(input: CreateTaskInput): Promise<Task> {
    const { rows } = await this.db.query<TaskRow>(
      `INSERT INTO tasks (title, description, status, due_date)
       VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
      [input.title, input.description ?? null, input.status, input.dueDate ?? null],
    );
    return toTask(rows[0]!);
  }

  async update(id: string, input: UpdateTaskInput): Promise<Task | null> {
    const sets: string[] = [];
    const values: unknown[] = [];

    for (const [field, column] of Object.entries(UPDATABLE_COLUMNS)) {
      const value = input[field as keyof UpdateTaskInput];
      if (value !== undefined) {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      }
    }
    values.push(id);

    const { rows } = await this.db.query<TaskRow>(
      `UPDATE tasks SET ${sets.join(', ')}, updated_at = now()
       WHERE id = $${values.length} RETURNING ${COLUMNS}`,
      values,
    );
    return rows[0] ? toTask(rows[0]) : null;
  }

  async delete(id: string): Promise<boolean> {
    const { rowCount } = await this.db.query('DELETE FROM tasks WHERE id = $1', [id]);
    return (rowCount ?? 0) > 0;
  }
}
