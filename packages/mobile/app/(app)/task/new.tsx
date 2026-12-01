import { useState } from 'react';
import { useFormDraftStore } from '@/features/quick-add/draftStore';
import { TaskFormScreen } from '@/features/tasks/screens/TaskFormScreen';
import { emptyForm, formFromDraft } from '@/features/tasks/taskForm';

/** The full form for a new task. Opens empty, or with the draft quick add handed over. */
export default function NewTask() {
  // Take the draft once, so a later "new task" starts empty.
  const [initial] = useState(() => {
    const draft = useFormDraftStore.getState().takeDraft();
    return draft ? formFromDraft(draft) : emptyForm();
  });
  return <TaskFormScreen initial={initial} />;
}
