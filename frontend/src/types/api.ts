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
// O que o cliente vê para pedir. `precoCentavos` vazio é "Preço a confirmar".
export type UnidadeDoCatalogo = { produtoUnidadeId: string; nome: string; conteudo: string | null; precoCentavos: number | null };
export type ProdutoDoCatalogo = {
  id: string;
  nome: string;
  categoria: string | null;
  fotoUrl: string | null;
  disponivel: boolean;
  unidades: UnidadeDoCatalogo[];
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
export type Pessoa = {
  id: string;
  nome: string;
  telefone: string;
  papel: Papel;
  clienteId: string | null;
  ativo: boolean;
  versao: number;
  temSenha: boolean;
  // Até quando vale o link aberto. O link em si só vem em LinkGerado.
  linkAte: string | null;
};
// `papel` vazio é o campo ainda sem escolha: quem recusa é a API.
export type DadosDaPessoa = { nome: string; telefone: string; papel?: Papel | '' };
// `caminho` dá acesso à conta. Fica só no estado da tela que mostra: nunca no React Query, no aparelho, no endereço ou em aviso.
export type LinkGerado = { nome: string; telefone: string; papel: Papel; expiraEm: string; caminho: string };
export type ConviteAberto = { nome: string; telefone: string; trocaDeSenha: boolean };
