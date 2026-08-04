param(
  [Parameter(Mandatory = $true)]
  [string]$ModelJsonPath,
  [Parameter(Mandatory = $true)]
  [string]$OutputPath
)

$ErrorActionPreference = "Stop"

function Get-CustomLayoutByName {
  param(
    [Parameter(Mandatory = $true)]$Presentation,
    [Parameter(Mandatory = $true)][string]$LayoutName
  )

  foreach ($layout in $Presentation.SlideMaster.CustomLayouts) {
    if ($layout.Name -eq $LayoutName) {
      return $layout
    }
  }

  throw "Could not find built-in layout '$LayoutName'."
}

function Set-PlaceholderText {
  param(
    [Parameter(Mandatory = $true)]$Placeholder,
    [string]$Text,
    [bool]$Bulleted = $false
  )

  if (-not $Placeholder) {
    return
  }

  $safeText = if ($null -eq $Text) { "" } else { $Text }
  $Placeholder.TextFrame.TextRange.Text = $safeText

  if (-not $Bulleted) {
    return
  }

  $paragraphCount = $Placeholder.TextFrame.TextRange.Paragraphs().Count
  for ($index = 1; $index -le $paragraphCount; $index += 1) {
    $paragraph = $Placeholder.TextFrame.TextRange.Paragraphs($index)
    if (-not [string]::IsNullOrWhiteSpace($paragraph.Text)) {
      $paragraph.ParagraphFormat.Bullet.Visible = -1
      $paragraph.IndentLevel = 1
    }
  }
}

function Set-SlideNotes {
  param(
    [Parameter(Mandatory = $true)]$Slide,
    [string]$NotesText
  )

  $safeNotes = if ($null -eq $NotesText) { "" } else { $NotesText }

  foreach ($shape in $Slide.NotesPage.Shapes) {
    $placeholderType = $null
    try {
      $placeholderType = $shape.PlaceholderFormat.Type
    } catch {
      $placeholderType = $null
    }

    if ($placeholderType -eq 2) {
      $shape.TextFrame.TextRange.Text = $safeNotes
      return
    }
  }
}

$slides = Get-Content -LiteralPath $ModelJsonPath -Raw | ConvertFrom-Json
$powerPoint = $null
$presentation = $null

try {
  $powerPoint = New-Object -ComObject PowerPoint.Application
  $presentation = $powerPoint.Presentations.Add()

  $titleSlideLayout = Get-CustomLayoutByName -Presentation $presentation -LayoutName "Title Slide"
  $titleAndContentLayout = Get-CustomLayoutByName -Presentation $presentation -LayoutName "Title and Content"

  $slideIndex = 1

  foreach ($slideModel in $slides) {
    $layout = if ($slideModel.layout -eq "Title Slide") { $titleSlideLayout } else { $titleAndContentLayout }
    $slide = $presentation.Slides.AddSlide($slideIndex, $layout)

    if ($slideModel.layout -eq "Title Slide") {
      Set-PlaceholderText -Placeholder $slide.Shapes.Placeholders.Item(1) -Text $slideModel.title
      Set-PlaceholderText -Placeholder $slide.Shapes.Placeholders.Item(2) -Text $slideModel.subtitle
    } else {
      Set-PlaceholderText -Placeholder $slide.Shapes.Placeholders.Item(1) -Text $slideModel.title
      $contentText = [string]::Join("`r`n", @($slideModel.bullets))
      Set-PlaceholderText -Placeholder $slide.Shapes.Placeholders.Item(2) -Text $contentText -Bulleted $true
    }

    Set-SlideNotes -Slide $slide -NotesText $slideModel.notes
    $slideIndex += 1
  }

  $outputDirectory = Split-Path -Parent $OutputPath
  if (-not (Test-Path $outputDirectory)) {
    New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
  }

  if (Test-Path $OutputPath) {
    Remove-Item -LiteralPath $OutputPath -Force
  }

  $presentation.SaveAs($OutputPath, 24)
} finally {
  if ($presentation) { $presentation.Close() }
  if ($powerPoint) { $powerPoint.Quit() }
  [System.GC]::Collect()
  [System.GC]::WaitForPendingFinalizers()
}
