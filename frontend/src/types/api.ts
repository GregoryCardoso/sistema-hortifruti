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
export type ClienteDaLista = { id: string; nome: string; telefone: string; ativo: boolean; enderecosAtivos: number };
export type Endereco = { id: string; descricao: string; referencia: string | null; ativo: boolean; versao: number };
export type Cliente = {
  id: string;
  nome: string;
  telefone: string;
  documento: string | null;
  ativo: boolean;
  versao: number;
  enderecos: Endereco[];
};
export type DadosDoCliente = { nome: string; telefone: string; documento: string };
export type DadosDoEndereco = { descricao: string; referencia: string };
export type ConviteAberto = { nome: string; telefone: string; trocaDeSenha: boolean };
