// POST /api/interfaces  { type: list | create | rename | delete }
import { defineEndpoint } from '../server/http.js';
import { interfacesActions } from '../server/actions/rede.js';

export default defineEndpoint({ actions: interfacesActions });
