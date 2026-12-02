// POST /api/objetos  { type: list }
import { defineEndpoint } from '../server/http.js';
import { objetosActions } from '../server/actions/rede.js';

export default defineEndpoint({ actions: objetosActions });
