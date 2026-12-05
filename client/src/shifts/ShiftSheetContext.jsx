import { createContext, useCallback, useContext, useState } from 'react';
import ShiftSheet from './ShiftSheet.jsx';

const Ctx = createContext(null);

// One add/edit shift sheet for the whole app. Pages read `changes` to reload after a save.
export function ShiftSheetProvider({ children }) {
  const [sheet, setSheet] = useState(null); // { shift? , date? , jobId? }
  const [changes, setChanges] = useState(0);

  const openAdd = useCallback((defaults = {}) => setSheet({ ...defaults }), []);
  const openEdit = useCallback((shift) => setSheet({ shift }), []);
  const close = useCallback(() => setSheet(null), []);
  const changed = useCallback(() => setChanges((n) => n + 1), []);

  return (
    <Ctx.Provider value={{ openAdd, openEdit, changes, changed }}>
      {children}
      {sheet && <ShiftSheet {...sheet} onClose={close} onSaved={changed} />}
    </Ctx.Provider>
  );
}

export const useShiftSheet = () => useContext(Ctx);
