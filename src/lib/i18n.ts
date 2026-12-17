export type Locale = "es" | "pt" | "en";

export const DICT = {
  es: {
    badge: "Open Source · 100% On-Chain · Base",
    title: "Conta Exit",
    subtitle:
      "Convierte tu cBRL directamente a sus reservas (BRS o BRLA) o haz swap a USDC en Base, sin depender de los servidores de Conta.",
    feeNoticeTitle: "Comisión del 2.5% para cripto · 0% por Pix en la app",
    feeNoticeBody:
      "Pasar de cBRL a cualquier otra cripto (BRS, BRLA o USDC) tiene una comisión de 2.5%. Si prefieres retirar a reales sin comisión, siempre puedes hacer un Pix desde la app de Conta con 0% de comisión: 10 cBRL → 10 BRL.",
    feeNoticeLink: "Abrir app de Conta",
    connectWallet: "Conectar wallet",
    disconnect: "Desconectar",
    switchToBase: "Cambiar a Base",
    wrongNetwork: "Tu wallet está en otra red. Cambia a Base (Chain ID 8453) para continuar.",
    selfCustodyTip:
      "¿Exportaste tu Private Key desde Conta › Seguridad? Impórtala en MetaMask o Rabby, asegúrate de tener un poco de ETH en Base para el gas y conéctala aquí.",
    noEthGas:
      "Tu wallet tiene 0 ETH en Base. Necesitas una pequeña cantidad de ETH en Base (~$0.05) para pagar el gas de la transacción.",
    frozenBanner: "Esta cuenta está congelada en el contrato cBRL y no puede ejecutar retiros.",
    pausedBanner: "El dominio de stablecoin está pausado temporalmente en el contrato.",
    upgradePendingBanner:
      "Nota on-chain: redeem() aún devuelve WithdrawalQuoteRequired en Base. Una vez ejecutado el Safe upgrade RedeemNoKycCut en conta-contracts, los rescates directos a BRS y BRLA quedarán activos.",
    amountLabel: "Cantidad de cBRL a convertir",
    balanceLabel: "Saldo",
    max: "Máx",
    outputLabel: "Recibir como",
    protocolFee: "Comisión del contrato",
    estimatedOut: "Recibes estimado",
    reserveLiquidity: "Reserva disponible en el Diamond",
    routeLabel: "Ruta on-chain",
    slippageLabel: "Slippage máximo",
    usdcRouteBadge: "Mejor precio: Uniswap v4 / Aero",
    insufficientBalance: "Saldo de cBRL insuficiente.",
    insufficientLiquidity: "El Diamond no tiene suficiente liquidez de esta reserva para ese monto.",
    redeemAction: "Convertir cBRL → {symbol}",
    step1RedeemAction: "Paso 1/2 · Rescatar cBRL → {symbol}",
    step2ApproveAction: "Paso 2/2 · Aprobar {symbol} para swap",
    step2ApprovePermit2Action: "Paso 2/2 · Autorizar Universal Router (Permit2)",
    step2SwapAction: "Paso 2/2 · Swap {symbol} → USDC",
    existingReserveSwapTitle: "¿Ya tienes {symbol} en tu wallet?",
    existingReserveSwapCopy:
      "Tienes {balance} {symbol} disponibles para cambiar directo a USDC en Base.",
    txPending: "Confirma la transacción en tu wallet…",
    txConfirming: "Esperando confirmación en Base…",
    txSuccess: "Transacción confirmada en Base",
    viewOnBasescan: "Ver en BaseScan",
    contractsTitle: "Contratos verificados en Base (sin backend)",
    reservesTitle: "Reservas live del Diamond",
    rpcLabel: "RPC de Base",
    rpcReset: "Usar RPC por defecto",
    loadingQuote: "Cotizando on-chain…",
    noQuote: "No se pudo obtener cotización on-chain para este monto.",
  },
  pt: {
    badge: "Open Source · 100% On-Chain · Base",
    title: "Conta Exit",
    subtitle:
      "Converta seu cBRL diretamente para as reservas (BRS ou BRLA) ou faça swap para USDC na Base, sem depender dos servidores da Conta.",
    feeNoticeTitle: "Taxa de 2,5% para cripto · 0% no Pix pelo app",
    feeNoticeBody:
      "Passar de cBRL para qualquer outra cripto (BRS, BRLA ou USDC) tem taxa de 2,5%. Se preferir sacar em reais sem taxa, você sempre pode fazer um Pix pelo app da Conta com 0% de taxa: 10 cBRL → 10 BRL.",
    feeNoticeLink: "Abrir app da Conta",
    connectWallet: "Conectar carteira",
    disconnect: "Desconectar",
    switchToBase: "Trocar para Base",
    wrongNetwork: "Sua carteira está em outra rede. Troque para Base (Chain ID 8453) para continuar.",
    selfCustodyTip:
      "Exportou sua chave privada em Conta › Segurança? Importe no MetaMask ou Rabby, garanta um pouco de ETH na Base para o gás e conecte aqui.",
    noEthGas:
      "Sua carteira tem 0 ETH na Base. Você precisa de um pouco de ETH na Base (~$0,05) para pagar o gás da transação.",
    frozenBanner: "Esta conta está congelada no contrato cBRL e não pode fazer resgates.",
    pausedBanner: "O domínio de stablecoin está temporariamente pausado no contrato.",
    upgradePendingBanner:
      "Nota on-chain: redeem() ainda retorna WithdrawalQuoteRequired na Base. Assim que o Safe upgrade RedeemNoKycCut em conta-contracts for executado, os resgates diretos em BRS e BRLA ficarão ativos.",
    amountLabel: "Quantidade de cBRL para converter",
    balanceLabel: "Saldo",
    max: "Máx",
    outputLabel: "Receber como",
    protocolFee: "Taxa do contrato",
    estimatedOut: "Você recebe (estimado)",
    reserveLiquidity: "Reserva disponível no Diamond",
    routeLabel: "Rota on-chain",
    slippageLabel: "Slippage máximo",
    usdcRouteBadge: "Melhor preço: Uniswap v4 / Aero",
    insufficientBalance: "Saldo de cBRL insuficiente.",
    insufficientLiquidity: "O Diamond não tem liquidez suficiente desta reserva para este valor.",
    redeemAction: "Converter cBRL → {symbol}",
    step1RedeemAction: "Passo 1/2 · Resgatar cBRL → {symbol}",
    step2ApproveAction: "Passo 2/2 · Aprovar {symbol} para swap",
    step2ApprovePermit2Action: "Passo 2/2 · Autorizar Universal Router (Permit2)",
    step2SwapAction: "Passo 2/2 · Swap {symbol} → USDC",
    existingReserveSwapTitle: "Já tem {symbol} na carteira?",
    existingReserveSwapCopy:
      "Você tem {balance} {symbol} disponíveis para trocar direto por USDC na Base.",
    txPending: "Confirme a transação na sua carteira…",
    txConfirming: "Aguardando confirmação na Base…",
    txSuccess: "Transação confirmada na Base",
    viewOnBasescan: "Ver no BaseScan",
    contractsTitle: "Contratos verificados na Base (sem backend)",
    reservesTitle: "Reservas ao vivo do Diamond",
    rpcLabel: "RPC da Base",
    rpcReset: "Usar RPC padrão",
    loadingQuote: "Cotando on-chain…",
    noQuote: "Não foi possível obter cotação on-chain para este valor.",
  },
  en: {
    badge: "Open Source · 100% On-Chain · Base",
    title: "Conta Exit",
    subtitle:
      "Convert your cBRL directly into its backing reserves (BRS or BRLA) or swap to USDC on Base, with zero dependency on Conta servers.",
    feeNoticeTitle: "2.5% crypto conversion fee · 0% Pix in the app",
    feeNoticeBody:
      "Converting cBRL into any other crypto (BRS, BRLA, or USDC) carries a 2.5% protocol fee. You can always withdraw via Pix from the Conta app at 0% fee: 10 cBRL → 10 BRL.",
    feeNoticeLink: "Open Conta app",
    connectWallet: "Connect wallet",
    disconnect: "Disconnect",
    switchToBase: "Switch to Base",
    wrongNetwork: "Your wallet is on another network. Switch to Base (Chain ID 8453) to continue.",
    selfCustodyTip:
      "Exported your Private Key from Conta › Security? Import it into MetaMask or Rabby, make sure you have a small amount of ETH on Base for gas, and connect here.",
    noEthGas:
      "Your wallet has 0 ETH on Base. You need a small amount of ETH on Base (~$0.05) to pay for gas.",
    frozenBanner: "This account is frozen on the cBRL contract and cannot redeem.",
    pausedBanner: "The stablecoin domain is temporarily paused on the contract.",
    upgradePendingBanner:
      "On-chain note: redeem() currently reverts WithdrawalQuoteRequired on Base. Once the RedeemNoKycCut Safe upgrade from conta-contracts executes, direct BRS/BRLA redemptions will be active.",
    amountLabel: "Amount of cBRL to convert",
    balanceLabel: "Balance",
    max: "Max",
    outputLabel: "Receive as",
    protocolFee: "Contract fee",
    estimatedOut: "Estimated output",
    reserveLiquidity: "Diamond reserve liquidity",
    routeLabel: "On-chain route",
    slippageLabel: "Max slippage",
    usdcRouteBadge: "Best price: Uniswap v4 / Aero",
    insufficientBalance: "Insufficient cBRL balance.",
    insufficientLiquidity: "The Diamond does not have enough liquidity in this reserve for that amount.",
    redeemAction: "Convert cBRL → {symbol}",
    step1RedeemAction: "Step 1/2 · Redeem cBRL → {symbol}",
    step2ApproveAction: "Step 2/2 · Approve {symbol} for swap",
    step2ApprovePermit2Action: "Step 2/2 · Authorize Universal Router (Permit2)",
    step2SwapAction: "Step 2/2 · Swap {symbol} → USDC",
    existingReserveSwapTitle: "Already holding {symbol}?",
    existingReserveSwapCopy:
      "You have {balance} {symbol} ready to swap straight into USDC on Base.",
    txPending: "Confirm the transaction in your wallet…",
    txConfirming: "Waiting for Base confirmation…",
    txSuccess: "Transaction confirmed on Base",
    viewOnBasescan: "View on BaseScan",
    contractsTitle: "Verified Base contracts (zero backend)",
    reservesTitle: "Live Diamond reserves",
    rpcLabel: "Base RPC URL",
    rpcReset: "Reset to default RPC",
    loadingQuote: "Quoting on-chain…",
    noQuote: "Could not obtain an on-chain quote for this amount.",
  },
} as const;

export type DictKey = keyof (typeof DICT)["en"];

export function translate(
  locale: Locale,
  key: DictKey,
  vars?: Record<string, string>,
): string {
  let out: string = DICT[locale][key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replaceAll(`{${k}}`, v);
    }
  }
  return out;
}
