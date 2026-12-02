import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ChevronDown, Users, X } from 'lucide-react';
import { useSavedGroups } from '@/hooks/useSavedGroups';
import { BUILT_IN_GROUPS, groupForSelection } from '@/lib/peopleGroups';

/**
 * Pick one or more team members, or a saved group; every page then shows their combined totals.
 * Nothing selected = whole team. Same look as TeamFilter.
 */
export default function PeopleFilter({ people, selected, onChange }: {
  people: string[]; selected: string[]; onChange: (selected: string[]) => void;
}) {
  const { groups, saveGroup, deleteGroup, saving, canSave } = useSavedGroups();
  const [query, setQuery] = useState('');
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const activeGroup = groupForSelection(selected, groups);
  const label =
    selected.length === 0 ? 'Whole team'
    : activeGroup ? activeGroup.name
    : selected.length === 1 ? selected[0]
    : `${selected.length} people`;
  const toggle = (p: string, on: boolean) => onChange(on ? [...selected, p] : selected.filter(x => x !== p));
  const shown = people.filter(p => p.toLowerCase().includes(query.trim().toLowerCase()));

  const save = async () => {
    const name = newName.trim();
    if (!name) return;
    if (BUILT_IN_GROUPS.some(g => g.name.toLowerCase() === name.toLowerCase())) {
      setError(`“${name}” is a built-in group — pick another name.`);
      return;
    }
    setError(null);
    try {
      await saveGroup(name, selected);
      setNewName('');
    } catch {
      setError('Could not save the group. Try again.');
    }
  };

  return (
    <Popover onOpenChange={open => { if (!open) { setQuery(''); setNewName(''); setError(null); } }}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-9 text-xs gap-1 font-normal w-40 justify-between"
          title={selected.length > 1 ? selected.join(', ') : undefined}>
          <span className="truncate">{label}</span>
          <ChevronDown className="w-3.5 h-3.5 opacity-50 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        {/* Groups: one click selects all members */}
        <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground px-1 pb-1">Groups</div>
        {groups.map(g => (
          <div key={g.id} className={`flex items-center gap-2 px-1 py-1 rounded hover:bg-muted ${activeGroup?.id === g.id ? 'bg-primary/10' : ''}`}>
            <Users className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <button type="button" className="text-xs flex-1 text-left truncate" title={g.members.join(', ')}
              onClick={() => onChange(g.members)}>
              {g.name} <span className="text-muted-foreground">({g.members.length})</span>
            </button>
            {!g.builtIn && (
              <button type="button" aria-label={`Delete group ${g.name}`} disabled={saving}
                className="text-muted-foreground hover:text-destructive disabled:opacity-50"
                onClick={() => { void deleteGroup(g.id); }}>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}

        <div className="border-t my-2" />

        {/* People */}
        <Input
          placeholder="Search people..."
          value={query}
          onChange={e => setQuery(e.target.value)}
          className="h-8 text-xs mb-2"
        />
        <button type="button" className="text-xs text-primary hover:underline px-1 pb-2 disabled:opacity-50"
          disabled={selected.length === 0} onClick={() => onChange([])}>
          Whole team
        </button>
        <div className="max-h-60 overflow-y-auto">
          {shown.map(p => (
            <div key={p} className="flex items-center gap-2 px-1 py-1 rounded hover:bg-muted">
              <Checkbox id={`person-${p}`} checked={selected.includes(p)} onCheckedChange={v => toggle(p, v === true)} />
              <label htmlFor={`person-${p}`} className="text-xs flex-1 cursor-pointer truncate">{p}</label>
              <button type="button" className="text-[10px] text-muted-foreground hover:text-foreground"
                onClick={() => onChange([p])}>Only</button>
            </div>
          ))}
          {shown.length === 0 && <p className="text-xs text-muted-foreground px-1 py-2">No one matches “{query}”.</p>}
        </div>

        {/* Save the current selection as a group (2+ people, not already a group) */}
        {canSave && selected.length > 1 && !activeGroup && (
          <form className="border-t mt-2 pt-2 flex gap-1" onSubmit={e => { e.preventDefault(); void save(); }}>
            <Input
              placeholder={`Save these ${selected.length} as…`}
              value={newName}
              onChange={e => setNewName(e.target.value)}
              className="h-8 text-xs"
              maxLength={40}
            />
            <Button type="submit" size="sm" className="h-8 text-xs" disabled={saving || !newName.trim()}>Save</Button>
          </form>
        )}
        {error && <p className="text-[11px] text-destructive px-1 pt-1">{error}</p>}
      </PopoverContent>
    </Popover>
  );
}
