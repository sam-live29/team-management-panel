import React, { useEffect, useState } from 'react';
import {
  Member,
  PRIORITY_META,
  Priority,
  PlaneStoreState,
  ProjectNetwork,
} from '../types/plane';
import { Button, Dialog, Field, Input, Select, Textarea } from './ui';

interface CreateWorkItemModalProps {
  open: boolean;
  store: PlaneStoreState;
  defaultProjectId?: string;
  defaultCycleId?: string | null;
  defaultModuleId?: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    projectId: string;
    title: string;
    description: string;
    stateId: string;
    priority: Priority;
    assigneeIds: string[];
    labelIds: string[];
    cycleId: string | null;
    moduleIds: string[];
    estimatePoint: number | null;
    startDate: string | null;
    targetDate: string | null;
  }) => void;
}

export function CreateWorkItemModal({
  open,
  store,
  defaultProjectId,
  defaultCycleId,
  defaultModuleId,
  onClose,
  onSubmit,
}: CreateWorkItemModalProps) {
  const initialProj = defaultProjectId ?? store.projects[0]?.id ?? '';
  const [projectId, setProjectId] = useState(initialProj);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [stateId, setStateId] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [assigneeId, setAssigneeId] = useState('');
  const [cycleId, setCycleId] = useState('');
  const [moduleId, setModuleId] = useState('');
  const [estimatePoint, setEstimatePoint] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      const pid = defaultProjectId ?? store.projects[0]?.id ?? '';
      setProjectId(pid);
      const todo =
        store.states.find((s) => s.projectId === pid && s.group === 'unstarted') ??
        store.states.find((s) => s.projectId === pid);
      setStateId(todo?.id ?? '');
      setTitle('');
      setDescription('');
      setPriority('medium');
      setAssigneeId('');
      setCycleId(defaultCycleId ?? '');
      setModuleId(defaultModuleId ?? '');
      setEstimatePoint('');
      setTargetDate('');
      setError('');
    }
  }, [open, defaultProjectId, defaultCycleId, defaultModuleId, store.projects, store.states]);

  const projectStates = store.states
    .filter((s) => s.projectId === projectId)
    .sort((a, b) => a.order - b.order);
  const projectCycles = store.cycles.filter((c) => c.projectId === projectId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId) {
      setError('Create a project first before adding work items.');
      return;
    }
    if (!title.trim()) {
      setError('Work item title is required.');
      return;
    }
    onSubmit({
      projectId,
      title: title.trim(),
      description: description.trim(),
      stateId: stateId || projectStates[0]?.id || '',
      priority,
      assigneeIds: assigneeId ? [assigneeId] : [],
      labelIds: [],
      cycleId: cycleId || null,
      moduleIds: moduleId ? [moduleId] : [],
      estimatePoint: estimatePoint ? Number(estimatePoint) : null,
      startDate: null,
      targetDate: targetDate || null,
    });
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create work item"
      description="Add a tracked task to a project workflow."
      size="lg"
      headerExtra={
        <div className="w-40">
          <Select
            aria-label="Select project"
            selectSize="sm"
            value={projectId}
            onChange={(e) => {
              const nextPid = e.target.value;
              setProjectId(nextPid);
              const st =
                store.states.find((s) => s.projectId === nextPid && s.group === 'unstarted') ??
                store.states.find((s) => s.projectId === nextPid);
              setStateId(st?.id ?? '');
              setCycleId('');
              setModuleId('');
            }}
          >
            {store.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>
      }
      onSubmit={handleSubmit}
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit">
            Create work item
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title" htmlFor="cwi-title" error={error}>
          <Input
            id="cwi-title"
            autoFocus
            type="text"
            hasError={!!error}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (error) setError('');
            }}
            placeholder="Summarize the work item"
          />
        </Field>

        <Field label="Description" htmlFor="cwi-desc" hint="Optional">
          <Textarea
            id="cwi-desc"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Add context, acceptance criteria, or links..."
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="State" htmlFor="cwi-state">
            <Select
              id="cwi-state"
              selectSize="sm"
              value={stateId}
              onChange={(e) => setStateId(e.target.value)}
            >
              {projectStates.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Priority" htmlFor="cwi-priority">
            <Select
              id="cwi-priority"
              selectSize="sm"
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
            >
              {(['urgent', 'high', 'medium', 'low', 'none'] as Priority[]).map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Assignee" htmlFor="cwi-assignee">
            <Select
              id="cwi-assignee"
              selectSize="sm"
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
            >
              <option value="">Unassigned</option>
              {store.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Cycle" htmlFor="cwi-cycle">
            <Select
              id="cwi-cycle"
              selectSize="sm"
              value={cycleId}
              onChange={(e) => setCycleId(e.target.value)}
            >
              <option value="">No cycle</option>
              {projectCycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Estimate" htmlFor="cwi-estimate">
            <Select
              id="cwi-estimate"
              selectSize="sm"
              value={estimatePoint}
              onChange={(e) => setEstimatePoint(e.target.value)}
              className="font-mono"
            >
              <option value="">None</option>
              {[1, 2, 3, 5, 8, 13].map((pt) => (
                <option key={pt} value={pt}>
                  {pt} pts
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Target date" htmlFor="cwi-target">
            <Input
              id="cwi-target"
              type="date"
              inputSize="sm"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="font-mono text-[12px]"
            />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

interface CreateProjectModalProps {
  open: boolean;
  members?: Member[];
  currentUserId?: string;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    identifier: string;
    description: string;
    network: ProjectNetwork;
    leadId?: string;
  }) => void;
}

export function CreateProjectModal({
  open,
  members = [],
  currentUserId = '',
  onClose,
  onSubmit,
}: CreateProjectModalProps) {
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [identifierTouched, setIdentifierTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [leadId, setLeadId] = useState(currentUserId);
  const [network, setNetwork] = useState<ProjectNetwork>('public');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setName('');
      setIdentifier('');
      setIdentifierTouched(false);
      setDescription('');
      setLeadId(currentUserId || members[0]?.id || '');
      setNetwork('public');
      setError('');
    }
  }, [open, currentUserId, members]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Project name is required.');
      return;
    }
    const idCode = (identifier.trim() || name.trim().replace(/[^a-zA-Z0-9]/g, '').slice(0, 3)).toUpperCase();
    onSubmit({
      name: name.trim(),
      identifier: idCode || 'PRJ',
      description: description.trim(),
      network,
      leadId: leadId || undefined,
    });
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create project"
      description="Organize work items, cycles, modules, and docs in a dedicated space."
      size="md"
      onSubmit={handleSubmit}
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit">
            Create project
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field label="Project name" htmlFor="cp-name" error={error}>
              <Input
                id="cp-name"
                autoFocus
                type="text"
                hasError={!!error}
                value={name}
                onChange={(e) => {
                  const v = e.target.value;
                  setName(v);
                  if (!identifierTouched) {
                    setIdentifier(v.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase());
                  }
                  if (error) setError('');
                }}
                placeholder="e.g. Web Platform"
              />
            </Field>
          </div>
          <Field label="Identifier" htmlFor="cp-id">
            <Input
              id="cp-id"
              type="text"
              maxLength={5}
              value={identifier}
              onChange={(e) => {
                setIdentifierTouched(true);
                setIdentifier(e.target.value.toUpperCase());
              }}
              placeholder="WEB"
              className="font-mono uppercase"
            />
          </Field>
        </div>

        <Field label="Description" htmlFor="cp-desc" hint="Optional">
          <Textarea
            id="cp-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What does this project track?"
          />
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Project lead" htmlFor="cp-lead">
            <Select
              id="cp-lead"
              selectSize="sm"
              value={leadId}
              onChange={(e) => setLeadId(e.target.value)}
            >
              {members.length === 0 ? (
                <option value="">Workspace Admin</option>
              ) : (
                members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.role})
                  </option>
                ))
              )}
            </Select>
          </Field>

          <Field label="Visibility" htmlFor="cp-net">
            <Select
              id="cp-net"
              selectSize="sm"
              value={network}
              onChange={(e) => setNetwork(e.target.value as ProjectNetwork)}
            >
              <option value="public">Public</option>
              <option value="private">Private</option>
            </Select>
          </Field>
        </div>
      </div>
    </Dialog>
  );
}
