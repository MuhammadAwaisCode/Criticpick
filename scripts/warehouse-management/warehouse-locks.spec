-- PostgreSQL isolationtester spec for a disposable database with migration 01.
-- Fixture setup uses the existing test vendor and a warehouse with no dependencies.
-- Run in a test schema using the same guard functions and minimal public fixture tables.
setup {
 CREATE TABLE public.lifecycle_probe(warehouse_id uuid);
 CREATE TRIGGER warehouse_assignment AFTER INSERT ON public.lifecycle_probe
 FOR EACH ROW EXECUTE FUNCTION cp_warehouse.guard_assignment();
}
teardown { DROP TABLE public.lifecycle_probe; }
session writer
step begin_write { BEGIN; }
step assign { INSERT INTO public.lifecycle_probe SELECT id FROM public.vendor_warehouses WHERE warehouse_name='Race fixture'; }
step finish_write { ROLLBACK; }
session retire
step begin_retire { BEGIN; }
step deactivate { UPDATE public.vendor_warehouses SET is_active=false WHERE warehouse_name='Race fixture'; }
step undo { ROLLBACK; }
permutation begin_write assign begin_retire deactivate finish_write undo
permutation begin_retire deactivate begin_write assign undo finish_write
