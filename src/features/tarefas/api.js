/**
 * Chamadas da tela de tarefas. Mesmos endpoints e corpos de antes:
 * - Filha: POST /api/getTasks {uuid[, taskId]}
 * - Pai:   POST /api/getTasksDestinataria {uuid[, taskId]}
 * - Status: POST /api/updateOrDeleteTask {type:'update', status, taskId}
 */

const endpointFor = (role) => (role === 'pai' ? '/api/getTasksDestinataria' : '/api/getTasks');

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

/** As 10 tarefas mais recentes. O 404 de "sem tarefas" vira lista vazia (corrige B3). */
export async function fetchTasks({ role, uuid }) {
  if (!uuid) return [];
  const { response, data } = await postJson(endpointFor(role), { uuid });
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(data?.message || 'Erro ao buscar tarefas');
  return Array.isArray(data?.tasks) ? data.tasks : [];
}

export async function fetchTaskDetail({ role, uuid, taskId }) {
  const { response, data } = await postJson(endpointFor(role), { uuid, taskId });
  if (response.status === 404) throw new Error('Tarefa não encontrada');
  if (!response.ok || !data?.task) throw new Error(data?.message || 'Erro ao buscar os detalhes da tarefa');
  return data.task;
}

export async function updateTaskStatus({ taskId, status }) {
  const { response, data } = await postJson('/api/updateOrDeleteTask', { type: 'update', status, taskId });
  if (!response.ok) throw new Error(data?.message || 'Erro ao atualizar o status da tarefa');
  return data;
}
