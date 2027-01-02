import React from 'react';
import { clientErrorReporter } from '../lib/clientErrorReporter';
import { botaoPrincipal, cartao, leitura, quebra, recuoDoCartao, textoSuave, tituloTela } from './common/estilos';

// NOVO-01 — sem um error boundary, qualquer erro ao abrir uma tela (inclusive
// o arquivo da tela não existir mais depois de um deploy) desmonta o app
// inteiro e deixa a tela em branco. Este boundary envolve só a área das
// telas: a navegação continua de pé, e trocar de tela (`resetKey`) limpa o
// aviso. O erro vai para o registro de erros do cliente (NOVO-02).

interface Props {
  resetKey: string;
  children: React.ReactNode;
}

interface State {
  erro: Error | null;
}

export class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { erro: null };

  static getDerivedStateFromError(erro: Error): State {
    return { erro };
  }

  componentDidCatch(erro: Error, info: React.ErrorInfo) {
    console.error('[AppErrorBoundary] falha ao exibir a tela', erro, info.componentStack);
    clientErrorReporter.report('boundary', erro);
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.erro && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ erro: null });
    }
  }

  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <div
        id="app-load-error"
        role="alert"
        className={`max-w-md mx-auto my-16 ${cartao} ${recuoDoCartao} ${quebra} text-center`}
      >
        <h2 className={tituloTela}>
          Não foi possível abrir esta tela
        </h2>
        <p className={`mt-2 ${leitura} ${textoSuave}`}>
          Pode ter saído uma versão nova da Hígia ou a conexão caiu. Recarregar a página costuma resolver.
        </p>
        <button
          id="btn-app-load-error-reload"
          type="button"
          onClick={() => window.location.reload()}
          className={`mt-5 ${botaoPrincipal}`}
        >
          Recarregar
        </button>
      </div>
    );
  }
}
