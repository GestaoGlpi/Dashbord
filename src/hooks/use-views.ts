import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { deleteViewFn, listViewsFn, saveViewFn } from "@/lib/views.functions";
import type { SavedView } from "@/lib/views";

const KEY = ["views"] as const;

/** Visões salvas (filtros + aba), pessoais e compartilhadas. */
export function useViews() {
  const qc = useQueryClient();
  const list = useServerFn(listViewsFn);
  const save = useServerFn(saveViewFn);
  const remove = useServerFn(deleteViewFn);
  const q = useQuery({ queryKey: KEY, queryFn: () => list(), staleTime: 60_000 });
  const done = () => qc.invalidateQueries({ queryKey: KEY });
  return {
    mine: q.data?.mine ?? [],
    shared: q.data?.shared ?? [],
    save: useMutation({
      mutationFn: (v: { shared: boolean; view: SavedView }) => save({ data: v }),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: (v: { shared: boolean; id: string }) => remove({ data: v }),
      onSuccess: done,
    }),
  };
}
