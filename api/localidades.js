// POST /api/localidades  { type: list | create | rename | delete | import }
import { defineEndpoint } from '../server/http.js';
import { localidadesActions } from '../server/actions/rede.js';

export default defineEndpoint({ actions: localidadesActions });
