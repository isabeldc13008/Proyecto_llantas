using SistemaLlantas.Domain.Entities;

namespace SistemaLlantas.Domain.Tests;

public sealed class LlantaFechaIngresoTests
{
    [Fact]
    public void DeNocheEnColombiaConservaLaFechaLocal() =>
        Assert.Equal(new DateOnly(2026, 3, 9), Llanta.HoyColombia(new DateTimeOffset(2026, 3, 10, 2, 0, 0, TimeSpan.Zero)));
}
