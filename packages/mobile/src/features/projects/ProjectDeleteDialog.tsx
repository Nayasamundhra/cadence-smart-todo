import { Dialog } from '@/components/ui/Dialog';

export interface ProjectDeleteDialogProps {
  visible: boolean;
  onChoose: (mode: 'delete_tasks' | 'move_to_inbox') => void;
  onCancel: () => void;
}

/** The delete confirmation of a project (O-02): its sections go, and the person chooses what happens to its tasks. */
export function ProjectDeleteDialog({ visible, onChoose, onCancel }: ProjectDeleteDialogProps) {
  return (
    <Dialog
      visible={visible}
      title="Delete this project?"
      message="Its sections are deleted. Choose what happens to its tasks."
      confirmLabel="Delete tasks too"
      secondary={{
        label: 'Move tasks to Inbox',
        onPress: () => onChoose('move_to_inbox'),
        destructive: false,
      }}
      onConfirm={() => onChoose('delete_tasks')}
      onCancel={onCancel}
    />
  );
}
