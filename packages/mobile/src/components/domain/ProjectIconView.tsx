import { createElement } from 'react';
import { projectIcon } from '@/design/icons/projectIcons';

export interface ProjectIconViewProps {
  /** The stored kebab-case icon name; an unknown one shows the folder. */
  name: string;
  size: number;
  color: string;
  strokeWidth?: number;
}

/** A project or saved-view icon by its stored name. (`createElement`: the component is picked from a table by name.) */
export function ProjectIconView({ name, size, color, strokeWidth }: ProjectIconViewProps) {
  return createElement(projectIcon(name), { size, color, strokeWidth });
}
