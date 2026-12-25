
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://slcmpijqtdxyhnfcalez.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_u1WbWeRy2HXQyZAtE3iWUg_lZRWZxos';

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);
