import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ModalEditarDetalhesManutencao } from './ModalEditarDetalhesManutencao';
import { criarInspecaoVazia } from '../constants/inspecaoManutencao';
import { InspecaoManutencao } from '../types/manutencao';

jest.mock('../hooks/useTiposEquipamento', () => ({
  useTiposEquipamento: () => ({ tiposEquipamento: [] }),
}));

jest.mock('./CampoAssinaturaDigital', () => ({
  CampoAssinaturaDigital: () => <div data-testid="campo-assinatura" />,
}));

describe('ModalEditarDetalhesManutencao', () => {
  const inspecaoBase: InspecaoManutencao = {
    ...criarInspecaoVazia(),
    id: 'man-1',
    numeroOrdemManutencao: 12,
    tag: 'TAG-01',
    modelo: 'CSEX420ACM',
    statusManutencao: 'EM_MANUTENCAO',
  };

  it('permite editar e salvar o modelo do equipamento na edição de detalhes', () => {
    const onSalvar = jest.fn();

    render(
      <ModalEditarDetalhesManutencao
        inspecao={inspecaoBase}
        onSalvar={onSalvar}
        onCancelar={jest.fn()}
      />,
    );

    const modeloInput = screen.getByLabelText(/Modelo/i) as HTMLInputElement;
    expect(modeloInput).toBeEnabled();
    expect(modeloInput).not.toHaveAttribute('readonly');
    expect(modeloInput.value).toBe('CSEX420ACM');

    fireEvent.change(modeloInput, { target: { value: 'CSEX550AC' } });
    expect(modeloInput.value).toBe('CSEX550AC');

    fireEvent.click(screen.getByRole('button', { name: /Salvar/i }));

    expect(onSalvar).toHaveBeenCalledWith(
      expect.objectContaining({
        modelo: 'CSEX550AC',
      }),
    );
  });

  it('desabilita a edição do modelo quando a manutenção está concluída', () => {
    render(
      <ModalEditarDetalhesManutencao
        inspecao={{ ...inspecaoBase, statusManutencao: 'CONCLUIDA' }}
        onSalvar={jest.fn()}
        onCancelar={jest.fn()}
      />,
    );

    const modeloInput = screen.getByLabelText(/Modelo/i);
    expect(modeloInput).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Salvar/i })).not.toBeInTheDocument();
  });

  it('desabilita a edição quando a manutenção está cancelada', () => {
    render(
      <ModalEditarDetalhesManutencao
        inspecao={{ ...inspecaoBase, statusManutencao: 'CANCELADA' }}
        onSalvar={jest.fn()}
        onCancelar={jest.fn()}
      />,
    );

    const modeloInput = screen.getByLabelText(/Modelo/i);
    expect(modeloInput).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Salvar/i })).not.toBeInTheDocument();
  });

  it('permite ao Douglas criar manutenção já com status CANCELADA mediante confirmação', () => {
    sessionStorage.setItem(
      'authUser',
      JSON.stringify({
        id: 'u-douglas',
        nome: 'Douglas Moreira Alves',
        email: 'douglas.alves@ambipar.com',
        ativo: true,
        precisaTrocarSenha: false,
      }),
    );

    const onSalvar = jest.fn();

    render(
      <ModalEditarDetalhesManutencao
        inspecao={{ ...inspecaoBase, id: undefined, destino: 'ESTOQUE' }}
        onSalvar={onSalvar}
        onCancelar={jest.fn()}
        isCreating
      />,
    );

    const statusSelect = screen.getByDisplayValue('Em Manutenção') as HTMLSelectElement;
    fireEvent.change(statusSelect, { target: { value: 'CANCELADA' } });

    const confirmCheckbox = screen.getByLabelText(
      /Confirmo que desejo cancelar esta manutenção/i,
    );
    fireEvent.click(confirmCheckbox);
    fireEvent.click(screen.getByRole('button', { name: /Salvar/i }));

    expect(onSalvar).toHaveBeenCalledWith(
      expect.objectContaining({
        statusManutencao: 'CANCELADA',
      }),
    );

    sessionStorage.clear();
  });
});
