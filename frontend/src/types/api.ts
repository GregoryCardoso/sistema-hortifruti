export type ApiSuccess<T> = { success: true; data: T };
export type ApiFailure = { success: false; error: { code: string; message: string; field?: string } };

export type Papel = 'admin' | 'funcionario' | 'cliente';
export type Usuario = { id: string; nome: string; papel: Papel };
export type Sessao = { usuario: Usuario | null };
export type Unidade = { id: string; nome: string; ativo: boolean };
export type UnidadeDoProduto = { unidadeId: string; nome: string; conteudo: string | null; principal: boolean; ativa: boolean };
export type Produto = {
  id: string;
  nome: string;
  categoria: string | null;
  fotoUrl: string | null;
  disponivel: boolean;
  ativo: boolean;
  versao: number;
  unidades: UnidadeDoProduto[];
};
export type DadosDoProduto = {
  nome: string;
  categoria: string;
  disponivel: boolean;
  unidades: { unidadeId: string; conteudo: string; principal: boolean }[];
};
export type ConviteAberto = { nome: string; telefone: string; trocaDeSenha: boolean };
