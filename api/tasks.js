// POST /api/tasks  { type: list | get | createRegra | createObjeto | createVpn | updateStatus | delete | mensagens | enviarMensagem | marcarLida }
import { defineEndpoint } from '../server/http.js';
import { tasksActions } from '../server/actions/tasks.js';

export default defineEndpoint({ actions: tasksActions });
