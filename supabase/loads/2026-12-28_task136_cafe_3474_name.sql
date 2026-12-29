-- Task 136: fix the double-encoded name of cafe 3474. One guarded row.
-- Previous value: 'Caonabo CafÃ©' (the accented letter is bytes C3 83 C2 A9).
-- Source: Overture release 2026-11-18.0, `names.primary`, which holds the same bytes.
update cafes set name = 'Caonabo Café', updated_at = now()
where id = 3474 and name = 'Caonabo CafÃ©';
