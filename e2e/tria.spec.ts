import { expect, test, type Page } from '@playwright/test';

async function loginAsMockOperator(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Correo').fill('juan.perez@tria.mx');
  await page.getByLabel('Contraseña', { exact: true }).fill('operador2026');
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page).toHaveURL(/\/lineas$/);
}

test.describe('TRIA flujos principales', () => {
  test('flujo completo: login → elegir línea → ver alertas → abrir detalle', async ({
    page,
  }) => {
    await loginAsMockOperator(page);

    await expect(
      page.getByRole('heading', { name: 'Mis líneas de producción' })
    ).toBeVisible();

    await page
      .getByRole('button', { name: /Empresa de botellas de plástico/i })
      .click();

    await expect(page).toHaveURL(/\/lineas\/1$/);
    await expect(
      page.getByRole('heading', { name: 'Empresa de botellas de plástico' })
    ).toBeVisible();
    await expect(page.getByText('REC')).toBeVisible();
    await expect(page.getByText(/Tiempo de operación:/i)).toBeVisible();

    await page.getByRole('link', { name: 'Ver todas' }).click();
    await expect(page).toHaveURL(/\/alertas$/);
    await expect(page.getByRole('heading', { name: 'ALERTAS' })).toBeVisible();

    await page
      .getByRole('button', { name: /ver detalle de/i })
      .first()
      .click();

    const modal = page.getByRole('dialog', { name: 'Detalle de alerta' });
    await expect(modal).toBeVisible();
    await expect(modal.getByText('Captura de la botella')).toBeVisible();
    await expect(modal.getByText('Latencia de alerta')).toBeVisible();

    await modal.getByRole('button', { name: 'Marcar como atendida' }).click();
    await expect(modal.getByRole('button', { name: /^Atendida$/ })).toBeDisabled();
  });

  test('configurar → ver indicadores → marcar alerta como atendida → ver cambiar el tiempo de reacción', async ({
    page,
  }) => {
    await loginAsMockOperator(page);

    await page
      .getByRole('button', { name: /Empresa de botellas de plástico/i })
      .click();
    await expect(page).toHaveURL(/\/lineas\/1$/);

    await page.getByRole('link', { name: 'Configuración' }).click();
    await expect(page).toHaveURL(/\/lineas\/1\/configuracion$/);

    await page.getByRole('button', { name: /general y turnos/i }).click();
    const costInput = page.getByLabel(/costo por botella/i);
    await costInput.fill('5.00');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Cambios guardados')).toBeVisible();

    await page.getByRole('link', { name: 'Ver indicadores' }).click();
    await expect(page).toHaveURL(/\/lineas\/1\/indicadores$/);

    const reactionCard = page.getByRole('article', {
      name: 'Tiempo de reacción',
    });
    await expect(reactionCard).toBeVisible();
    const initialReactionText = await reactionCard.textContent();

    await page.getByRole('link', { name: 'Volver a la línea' }).click();
    await expect(page).toHaveURL(/\/lineas\/1$/);

    await page.getByRole('button', { name: 'Atendida' }).first().click();

    await page.getByRole('link', { name: 'Indicadores', exact: true }).click();
    await expect(page).toHaveURL(/\/lineas\/1\/indicadores$/);
    await expect(reactionCard).toBeVisible();

    await expect(async () => {
      const updatedReactionText = await reactionCard.textContent();
      expect(updatedReactionText).not.toBe(initialReactionText);
    }).toPass();
  });

  const viewports = [
    { name: 'escritorio grande', width: 1440, height: 900 },
    { name: 'laptop chica', width: 1280, height: 720 },
    { name: 'tableta', width: 768, height: 1024 },
  ];

  for (const vp of viewports) {
    test(`diseño adaptable sin desbordamiento en ${vp.name} (${vp.width}x${vp.height})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await loginAsMockOperator(page);

      const checkNoOverflow = async () => {
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth > document.documentElement.clientWidth
        );
        expect(overflow).toBe(false);
      };

      await checkNoOverflow();

      await page
        .getByRole('button', { name: /Empresa de botellas de plástico/i })
        .click();
      await expect(page).toHaveURL(/\/lineas\/1$/);
      await checkNoOverflow();

      await page.getByRole('link', { name: 'Ver todas' }).click();
      await expect(page).toHaveURL(/\/alertas$/);
      await checkNoOverflow();
    });
  }
});
