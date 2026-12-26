export type ApiSuccess<T> = { success: true; data: T };
export type ApiFailure = { success: false; error: { code: string; message: string; field?: string } };

export type Papel = 'admin' | 'funcionario' | 'cliente';
export type Usuario = { id: string; nome: string; papel: Papel };
export type Sessao = { usuario: Usuario | null };
export type ConviteAberto = { nome: string; telefone: string; trocaDeSenha: boolean };
