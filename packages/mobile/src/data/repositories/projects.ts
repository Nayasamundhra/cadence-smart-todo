import {
  AppError,
  createProjectInput,
  createSectionInput,
  createWorkspaceInput,
  updateProjectInput,
  updateSectionInput,
  updateWorkspaceInput,
  type CreateProjectInput,
  type CreateSectionInput,
  type CreateWorkspaceInput,
  type ProjectRow,
  type SectionRow,
  type WorkspaceRow,
} from '@cadence/shared';
import { type z } from 'zod';
import { invalid, validate, type RepoContext } from './context';
import { appendPosition, moveInList, type MoveTarget } from './ordering';
import { read, write, type Recorder, type Row } from './recorder';
import { removeTask } from './tasks';

/** Workspaces (O-01), projects (O-02) and sections (O-03). */

const asWorkspace = (row: Row) => row as unknown as WorkspaceRow;
const asProject = (row: Row) => row as unknown as ProjectRow;
const asSection = (row: Row) => row as unknown as SectionRow;
const sameName = (a: unknown, b: string) => String(a).toLowerCase() === b.toLowerCase();

export function createWorkspacesRepo(ctx: RepoContext) {
  return {
    get(id: string): WorkspaceRow | undefined {
      return read(ctx, (r) => r.find('workspaces', id) as WorkspaceRow | undefined);
    },

    create(input: CreateWorkspaceInput) {
      return write(ctx, (r) => {
        const data = validate(createWorkspaceInput, input, 'Invalid workspace');
        const all = r.where('workspaces', {});
        if (all.some((w) => sameName(w.name, data.name))) {
          throw new AppError('conflict', `A workspace named "${data.name}" already exists`);
        }
        return asWorkspace(
          r.insert('workspaces', {
            ...r.base(),
            name: data.name,
            color: data.color ?? 'slate',
            icon: data.icon ?? 'layers',
            position: appendPosition(all),
            archived_at: null,
          }),
        );
      });
    },

    update(id: string, patch: z.input<typeof updateWorkspaceInput>) {
      return write(ctx, (r) => {
        const data = validate(updateWorkspaceInput, patch, 'Invalid workspace change');
        if (data.name !== undefined) {
          const clash = r
            .where('workspaces', {})
            .find((w) => w.id !== id && sameName(w.name, data.name!));
          if (clash)
            throw new AppError('conflict', `A workspace named "${data.name}" already exists`);
        }
        return asWorkspace(r.update('workspaces', id, data));
      });
    },

    reorder: (id: string, target: MoveTarget) =>
      write(ctx, (r) =>
        asWorkspace(moveInList(r, 'workspaces', id, target, r.where('workspaces', {}))),
      ),

    archive: (id: string) =>
      write(ctx, (r) => asWorkspace(r.update('workspaces', id, { archived_at: r.nowIso }))),
    unarchive: (id: string) =>
      write(ctx, (r) => asWorkspace(r.update('workspaces', id, { archived_at: null }))),
  };
}

export type ProjectDeleteMode = 'delete_tasks' | 'move_to_inbox';

function sectionsOf(r: Recorder, projectId: string): Row[] {
  return r.where('sections', { project_id: projectId });
}

export function createProjectsRepo(ctx: RepoContext) {
  return {
    get(id: string): ProjectRow | undefined {
      return read(ctx, (r) => r.find('projects', id) as ProjectRow | undefined);
    },

    create(input: CreateProjectInput) {
      return write(ctx, (r) => {
        const data = validate(createProjectInput, input, 'Invalid project');
        r.get('workspaces', data.workspace_id);
        return asProject(
          r.insert('projects', {
            ...r.base(),
            workspace_id: data.workspace_id,
            name: data.name,
            description: data.description ?? null,
            color: data.color ?? 'teal',
            icon: data.icon ?? 'folder',
            default_view: data.default_view ?? 'list',
            target_date: data.target_date ?? null,
            position: appendPosition(r.where('projects', { workspace_id: data.workspace_id })),
            archived_at: null,
          }),
        );
      });
    },

    update(id: string, patch: z.input<typeof updateProjectInput>) {
      return write(ctx, (r) => {
        const data = validate(updateProjectInput, patch, 'Invalid project change');
        if (data.workspace_id !== undefined) r.get('workspaces', data.workspace_id);
        return asProject(r.update('projects', id, data));
      });
    },

    /** Reorder within the project's workspace. */
    reorder: (id: string, target: MoveTarget) =>
      write(ctx, (r) => {
        const project = r.get('projects', id);
        const list = r.where('projects', { workspace_id: project.workspace_id as string });
        return asProject(moveInList(r, 'projects', id, target, list));
      }),

    archive: (id: string) =>
      write(ctx, (r) => asProject(r.update('projects', id, { archived_at: r.nowIso }))),
    unarchive: (id: string) =>
      write(ctx, (r) => asProject(r.update('projects', id, { archived_at: null }))),

    /**
     * Delete a project (O-02): either delete its tasks too, or move them to the Inbox. Its sections go
     * with it. One undo restores everything.
     */
    remove(id: string, mode: ProjectDeleteMode) {
      return write(ctx, (r) => {
        r.get('projects', id);
        const inProject = r.where('tasks', { project_id: id }).filter((t) => t.deleted_at === null);
        if (mode === 'delete_tasks') {
          for (const t of inProject.filter((t) => t.parent_task_id === null))
            removeTask(r, t.id as string);
        } else {
          for (const t of inProject)
            r.update('tasks', t.id as string, { project_id: null, section_id: null });
        }
        for (const s of sectionsOf(r, id)) r.remove('sections', s.id as string);
        r.remove('projects', id);
      });
    },
  };
}

export function createSectionsRepo(ctx: RepoContext) {
  const checkName = (r: Recorder, projectId: string, name: string, exceptId?: string) => {
    if (sectionsOf(r, projectId).some((s) => s.id !== exceptId && sameName(s.name, name))) {
      throw invalid(`This project already has a section named "${name}"`);
    }
  };

  return {
    get(id: string): SectionRow | undefined {
      return read(ctx, (r) => r.find('sections', id) as SectionRow | undefined);
    },

    create(input: CreateSectionInput) {
      return write(ctx, (r) => {
        const data = validate(createSectionInput, input, 'Invalid section');
        r.get('projects', data.project_id);
        checkName(r, data.project_id, data.name);
        return asSection(
          r.insert('sections', {
            ...r.base(),
            project_id: data.project_id,
            name: data.name,
            position: appendPosition(sectionsOf(r, data.project_id)),
            is_done_section: data.is_done_section ?? false,
          }),
        );
      });
    },

    update(id: string, patch: z.input<typeof updateSectionInput>) {
      return write(ctx, (r) => {
        const data = validate(updateSectionInput, patch, 'Invalid section change');
        const section = r.get('sections', id);
        if (data.name !== undefined) checkName(r, section.project_id as string, data.name, id);
        return asSection(r.update('sections', id, data));
      });
    },

    reorder: (id: string, target: MoveTarget) =>
      write(ctx, (r) => {
        const section = r.get('sections', id);
        return asSection(
          moveInList(r, 'sections', id, target, sectionsOf(r, section.project_id as string)),
        );
      }),

    /** Tasks in a deleted section move to "No section" (O-03). */
    remove(id: string) {
      return write(ctx, (r) => {
        r.get('sections', id);
        for (const t of r.where('tasks', { section_id: id }))
          r.update('tasks', t.id as string, { section_id: null });
        r.remove('sections', id);
      });
    },
  };
}
